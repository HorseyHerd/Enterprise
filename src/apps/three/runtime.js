// Enterprise Engine game runtime. Runs a scene as a game inside an isolated frame (Play button)
// or as an exported game. Scripts get a small, friendly API (self, scene, input, time, ui, audio, camera, game, net).
import * as THREE from 'three';
import { buildObject, setupEnvironment, applyTimeOfDay, loadFont, newRecord, geometryCacheKey, PRIMITIVES, DEG } from './build.js';
import { Physics, loadPhysics } from './physics.js';
import { NavGrid } from './pathfind.js';
import { createPipeline, applyQuality, pickQuality, ShadowFollower, QUALITY, QUALITY_ORDER, LOOKS } from './gfx.js';
import { Emitter, PARTICLE_PRESETS, isWaterRecord, setWaterTime } from './fx.js';
import { setupTouchControls } from './controls.js';
import { createInput } from './input.js';
import { setupMenu } from './menu.js';
import { FAMILIES, padFamily, padName, actionsInUse } from './gamepad.js';
import { GAME_BEHAVIORS, TRIGGER_BEHAVIORS, makeGameBehavior, resetSystems, applyGameSettings, updateSystems, setHealth, damage, heal, playerDown, respawn, invincible, hurtPlayer, give, has, take, activate, teleport, explosion, boost, isPlayer } from './systems.js';
import { applyAnimated, animSettings, evalChannel } from './anim.js';
import { linkSkins, evaluateRig, hasRig } from './rig.js';
import { guessClip, startClip } from './clips.js';
import { Flipbook, startAnim } from './sprites.js';
import { tileIndex, tileName, isSolidTile } from './tiles.js';
import { applyPose, readPose, presetPose, poseName, CharacterAnimator, CHAR_MOTIONS, motionKeys } from './character.js';

/* ============================== No-code behaviors ============================== */
export const BEHAVIORS = {
  player: { label: 'Player: walk and jump', icon: 'footprints', params: { speed: 6, jump: 7, camera: 'third-person' }, options: { camera: ['third-person', 'first-person', 'fixed'] } },
  topdown: { label: 'Player: top-down movement', icon: 'gamepad-2', params: { speed: 6, height: 14 } },
  player2d: { label: 'Player: 2D (run and jump, or walk around in a top view)', badge: 'Player', icon: 'footprints', params: { speed: 6, jump: 3.2, doubleJump: false, camera: 'follow' }, options: { camera: ['follow', 'fixed'] }, labels: { speed: 'Speed', jump: 'Jump height (m)', doubleJump: 'Double jump', camera: 'Camera' } },
  collectible: { label: 'Collectible (adds points)', icon: 'coins', params: { points: 1, sound: 'coin' } },
  goal: { label: 'Goal (next level, or the player wins)', badge: 'Goal', icon: 'trophy', params: { message: 'You win!', scene: '' }, labels: { message: 'Message when the game is won', scene: 'Go to scene (empty: the next level)' } },
  hazard: { label: 'Hazard (hurts the player)', icon: 'skull', params: { message: 'Ouch! Try again.', damage: 1 }, labels: { message: 'Message (without health)', damage: 'Damage (with health)' } },
  chase: { label: 'Chase the player', badge: 'Chases', icon: 'ghost', params: { speed: 2.5, range: 14, smart: true }, labels: { range: 'Sees the player within (m)', smart: 'Finds a way around walls' } },
  patrol: { label: 'Move back and forth', badge: 'Patrol', icon: 'move-horizontal', params: { axis: 'x', distance: 4, speed: 2 }, options: { axis: ['x', 'y', 'z'] } },
  spin: { label: 'Spin', icon: 'rotate-cw', params: { axis: 'y', speed: 90 }, options: { axis: ['x', 'y', 'z'] } },
  bob: { label: 'Float up and down', badge: 'Floats', icon: 'waves', params: { height: 0.25, speed: 0.5 } },
  bounce: { label: 'Bounce pad', icon: 'arrow-big-up', params: { force: 14 } },
  spawner: { label: 'Spawner', icon: 'boxes', params: { object: '', every: 2, max: 15, spread: 3 } },
  shooter: { label: 'Shoot when clicking', badge: 'Shooter', icon: 'crosshair', params: { speed: 22, size: 0.15, color: '#ffd84d', damage: 1 } },
  lifetime: { label: 'Disappear after time', badge: 'Timed', icon: 'timer', params: { seconds: 5 } },
  clickable: { label: 'Show a message when clicked', badge: 'Message', icon: 'mouse-pointer-click', params: { message: 'Hello!' } },
  music: { label: 'Play music / sound on start', badge: 'Music', icon: 'music', params: { sound: '', volume: 0.6, loop: true } },
  animator: { label: 'Animate as it moves (idle, walk, run, jump)', badge: 'Animated', icon: 'film', params: { idle: '', walk: '', run: '', jump: '', fall: '', runSpeed: 4.5, walkSpeed: 1.6, fade: 0.2, matchSpeed: true }, labels: { idle: 'Standing still', walk: 'Walking', run: 'Running', jump: 'Jumping up', fall: 'Falling', runSpeed: 'Runs above (m/s)', walkSpeed: 'Walk clip speed (m/s)', fade: 'Blend time (s)', matchSpeed: 'Steps keep pace with its speed' } },
  car: { label: 'Car: drive with WASD', icon: 'car', params: { speed: 28, acceleration: 14, steering: 32, camera: 'chase' }, options: { camera: ['chase', 'fixed'] } },
  ...GAME_BEHAVIORS,
};

/* ============================== Sound ============================== */
const _la = new THREE.Vector3(), _lf = new THREE.Vector3(), _lu = new THREE.Vector3(), _lq = new THREE.Quaternion();
function createAudio(assets) {
  let ctx = null, master = null, volume = 1; const buffers = new Map(); const playing = new Map();
  const ac = () => {
    if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)(); master = ctx.createGain(); master.gain.value = volume; master.connect(ctx.destination); }
    if (ctx.state === 'suspended') ctx.resume(); return ctx;
  };
  const posOf = (at) => { if (!at) return null; if (at.isVector3) return at; if (Array.isArray(at)) return { x: +at[0] || 0, y: +at[1] || 0, z: +at[2] || 0 }; if (at.position?.isVector3) return at.position; return typeof at.x === 'number' ? at : null; };
  const panner = (c, p) => {
    const n = c.createPanner(); n.panningModel = 'equalpower'; n.distanceModel = 'inverse'; n.refDistance = 4; n.maxDistance = 120; n.rolloffFactor = 1.2;
    if (n.positionX) { n.positionX.value = p.x; n.positionY.value = p.y; n.positionZ.value = p.z; } else n.setPosition(p.x, p.y, p.z);
    return n;
  };
  /** Where a short sound goes: straight out, or placed in the world (louder close by, from the side it comes from). */
  const out = (at, vol = 1) => {
    const c = ac(); let node = master; const p = posOf(at); const made = [];
    if (p) { const n = panner(c, p); n.connect(node); node = n; made.push(n); }
    if (vol !== 1) { const g = c.createGain(); g.gain.value = Math.max(0, +vol || 0); g.connect(node); node = g; made.push(g); }
    if (made.length) setTimeout(() => made.forEach((n) => n.disconnect()), 4000); // every effect is shorter than that
    return node;
  };
  const tone = (freq, dur, type = 'square', vol = 0.15, slideTo, when = 0, dest) => {
    const c = ac(); const t = c.currentTime + when; const o = c.createOscillator(); const g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(dest || master); o.start(t); o.stop(t + dur + 0.02);
  };
  const noise = (dur, vol = 0.3, cutoff = 2000, endCutoff = 200, dest) => {
    const c = ac(); const t = c.currentTime; const len = Math.ceil(c.sampleRate * dur); const b = c.createBuffer(1, len, c.sampleRate); const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = c.createBufferSource(); s.buffer = b; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(cutoff, t); f.frequency.exponentialRampToValueAtTime(endCutoff, t + dur);
    const g = c.createGain(); g.gain.value = vol; s.connect(f).connect(g).connect(dest || master); s.start(t);
  };
  const SFX = {
    coin: (o) => { tone(988, 0.08, 'square', 0.12, null, 0, o); tone(1319, 0.25, 'square', 0.12, null, 0.08, o); },
    jump: (o) => tone(280, 0.18, 'sine', 0.25, 620, 0, o),
    hit: (o) => noise(0.12, 0.35, 3000, 400, o),
    explosion: (o) => noise(0.7, 0.5, 1800, 60, o),
    laser: (o) => tone(1400, 0.18, 'sawtooth', 0.08, 180, 0, o),
    powerup: (o) => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12, 'square', 0.1, null, i * 0.07, o)),
    win: (o) => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.2, 'triangle', 0.18, null, i * 0.11, o)),
    lose: (o) => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.25, 'triangle', 0.18, null, i * 0.16, o)),
    click: (o) => tone(1800, 0.03, 'square', 0.06, null, 0, o),
    step: (o) => noise(0.05, 0.12, 900, 300, o),
  };
  const findAsset = (name) => { const n = String(name).toLowerCase().replace(/\.\w+$/, ''); return Object.entries(assets).find(([id, a]) => id === name || String(a.name || '').toLowerCase().replace(/\.\w+$/, '') === n); };
  async function bufferFor(name) {
    if (buffers.has(name)) return buffers.get(name);
    const hit = findAsset(name); if (!hit) return null;
    const p = fetch(hit[1].url).then((r) => r.arrayBuffer()).then((b) => ac().decodeAudioData(b)).catch(() => null); buffers.set(name, p); return p;
  }
  return {
    get context() { return ctx; }, unlock: () => ac(),
    get volume() { return volume; }, set volume(v) { volume = Math.max(0, Math.min(2, +v || 0)); if (master) master.gain.value = volume; },
    beep: (freq = 660, dur = 0.12, type = 'square', vol = 0.15, o = {}) => tone(freq, dur, type, vol, null, 0, out(o.at)),
    /** A built-in effect. { at: a position or object } places it in the world; { volume } makes it louder or quieter. */
    sfx: (name, o = {}) => (SFX[name] || SFX.click)(out(o.at, o.volume ?? 1)),
    async play(name, { volume: vol = 1, loop = false, at = null } = {}) {
      if (SFX[name]) return SFX[name](out(at, vol));
      const buf = await bufferFor(name); if (!buf) return console.warn('Sound not found: ' + name);
      const c = ac(); const s = c.createBufferSource(); s.buffer = buf; s.loop = loop; const g = c.createGain(); g.gain.value = vol; s.connect(g);
      const p = posOf(at); const n = p ? panner(c, p) : null; if (n) g.connect(n).connect(master); else g.connect(master);
      s.onended = () => { g.disconnect(); n?.disconnect(); };
      s.start(); if (loop) { playing.get(name)?.stop(); playing.set(name, s); } return s;
    },
    stop(name) { playing.get(name)?.stop(); playing.delete(name); },
    stopAll() { for (const s of playing.values()) try { s.stop(); } catch { } playing.clear(); },
    /** The listener follows the camera, so placed sounds come from the right direction. */
    listen(cam, flat = false) {
      if (!ctx || !cam) return; const L = ctx.listener;
      cam.getWorldPosition(_la); cam.getWorldDirection(_lf); _lu.set(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(_lq));
      if (flat) _la.z = 10; // 2D: as if just in front of the screen (the camera itself is far back), so sounds pan left and right with what makes them
      if (L.positionX) { L.positionX.value = _la.x; L.positionY.value = _la.y; L.positionZ.value = _la.z; L.forwardX.value = _lf.x; L.forwardY.value = _lf.y; L.forwardZ.value = _lf.z; L.upX.value = _lu.x; L.upY.value = _lu.y; L.upZ.value = _lu.z; }
      else { L.setPosition(_la.x, _la.y, _la.z); L.setOrientation(_lf.x, _lf.y, _lf.z, _lu.x, _lu.y, _lu.z); }
    },
    names: Object.keys(SFX),
  };
}

/* ============================== HUD ============================== */
function createUI(root) {
  const layer = document.createElement('div'); layer.className = 'eg-hud'; root.append(layer);
  const els = new Map();
  const place = (el, o = {}) => { Object.assign(el.style, { left: o.x != null ? (typeof o.x === 'number' ? o.x + 'px' : o.x) : '', top: o.y != null ? (typeof o.y === 'number' ? o.y + 'px' : o.y) : '', right: o.right != null ? o.right + 'px' : '', bottom: o.bottom != null ? o.bottom + 'px' : '', fontSize: (o.size || 22) + 'px', color: o.color || '#fff', textAlign: o.align || 'left' }); if (o.center) Object.assign(el.style, { left: '50%', transform: 'translateX(-50%)' }); };
  const ui = {
    text(id, text, o = {}) { let el = els.get(id); if (!el) { el = document.createElement('div'); el.className = 'eg-text'; layer.append(el); els.set(id, el); if (o.x == null && o.y == null && o.right == null && o.bottom == null && !o.center) o = { x: 16, y: 16 + 34 * (els.size - 1), ...o }; place(el, o); el._o = o; } else if (Object.keys(o).length) place(el, { ...el._o, ...o }); el.textContent = String(text); return el; },
    bar(id, value, o = {}) { let el = els.get(id); if (!el) { el = document.createElement('div'); el.className = 'eg-bar'; el.innerHTML = '<i></i>'; layer.append(el); els.set(id, el); Object.assign(el.style, { left: (o.x ?? 16) + 'px', top: (o.y ?? 60) + 'px', width: (o.width ?? 200) + 'px' }); } el.firstChild.style.width = Math.max(0, Math.min(1, value)) * 100 + '%'; el.firstChild.style.background = o.color || '#4ade80'; return el; },
    button(id, label, onClick, o = {}) { let el = els.get(id); if (!el) { el = document.createElement('button'); el.className = 'eg-btn'; layer.append(el); els.set(id, el); el.addEventListener('click', (e) => { e.stopPropagation(); el._fn?.(); }); place(el, { center: o.x == null, y: o.y ?? 80, ...o }); } el.textContent = label; el._fn = onClick; return el; },
    remove(id) { els.get(id)?.remove(); els.delete(id); },
    message(text, seconds = 2) { const el = document.createElement('div'); el.className = 'eg-msg'; el.textContent = text; layer.append(el); setTimeout(() => el.classList.add('out'), seconds * 1000); setTimeout(() => el.remove(), seconds * 1000 + 400); },
    clear() { for (const el of els.values()) el.remove(); els.clear(); },
    _layer: layer,
  };
  return ui;
}

const STYLE = `
.eg-hud { position: absolute; inset: 0; pointer-events: none; font: 600 22px Inter, system-ui, sans-serif; color: #fff; }
.eg-text { position: absolute; text-shadow: 0 2px 6px rgba(0,0,0,.6); white-space: pre; }
.eg-bar { position: absolute; height: 12px; border-radius: 6px; background: rgba(0,0,0,.45); overflow: hidden; } .eg-bar i { display: block; height: 100%; }
.eg-btn { position: absolute; pointer-events: auto; font: 600 16px Inter, system-ui, sans-serif; padding: 10px 18px; border-radius: 10px; border: 0; background: #fff; color: #111; cursor: pointer; }
.eg-msg { position: absolute; left: 50%; top: 18%; transform: translateX(-50%); width: max-content; max-width: 92%; font-size: 34px; font-weight: 800; text-shadow: 0 3px 12px rgba(0,0,0,.6); transition: opacity .4s; text-align: center; }
.eg-msg.out { opacity: 0; }
.eg-panel { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(5,6,10,.55); pointer-events: auto; backdrop-filter: blur(3px); }
.eg-panel > div { text-align: center; background: rgba(20,22,28,.9); padding: 28px 40px; border-radius: 18px; box-shadow: 0 20px 60px rgba(0,0,0,.5); }
.eg-panel h1 { margin: 0 0 6px; font-size: 40px; } .eg-panel p { margin: 0 0 18px; opacity: .8; font-weight: 500; }
.eg-panel button { font: 600 16px Inter, system-ui, sans-serif; padding: 10px 22px; border-radius: 10px; border: 0; background: #4f86ff; color: #fff; cursor: pointer; margin: 0 4px; }
.eg-hint { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); font: 500 14px Inter, system-ui, sans-serif; color: rgba(255,255,255,.75); background: rgba(0,0,0,.35); padding: 6px 12px; border-radius: 8px; pointer-events: none; transition: opacity .6s; }
.eg-hint.top { bottom: auto; top: calc(12px + env(safe-area-inset-top, 0px)); max-width: calc(100% - 140px); text-align: center; }
.eg-fade { position: absolute; inset: 0; z-index: 9; display: grid; place-items: center; background: #05060a; opacity: 0; transition: opacity .35s ease; pointer-events: none; font: 800 34px Inter, system-ui, sans-serif; color: #fff; text-align: center; padding: 0 5%; }
.eg-title { position: absolute; inset: 0; z-index: 8; display: grid; place-items: center; background: linear-gradient(180deg, rgba(5,6,10,.2), rgba(5,6,10,.7)); pointer-events: auto; text-align: center; color: #fff; font-family: Inter, system-ui, sans-serif; padding: 0 6%; }
.eg-title h1 { margin: 0 0 8px; font-size: clamp(34px, 8vw, 76px); font-weight: 900; letter-spacing: -.02em; line-height: 1.05; text-shadow: 0 4px 24px rgba(0,0,0,.6); overflow-wrap: anywhere; }
.eg-title .sub { margin: 0 0 26px; font-size: clamp(15px, 2.6vw, 22px); font-weight: 600; opacity: .9; text-shadow: 0 2px 10px rgba(0,0,0,.6); }
.eg-title button { font: 700 20px Inter, system-ui, sans-serif; padding: 14px 46px; border-radius: 14px; border: 0; background: #4f86ff; color: #fff; cursor: pointer; box-shadow: 0 10px 30px rgba(79,134,255,.45); }
.eg-title button:focus-visible { outline: 3px solid #fff; outline-offset: 3px; }
.eg-title .best { margin: 18px 0 0; font-weight: 700; opacity: .88; } .eg-title .how { margin: 10px 0 0; font-size: 14px; font-weight: 500; opacity: .72; }
.eg-cross { position: absolute; left: 50%; top: 50%; width: 6px; height: 6px; margin: -3px 0 0 -3px; border-radius: 50%; background: rgba(255,255,255,.85); box-shadow: 0 0 0 2px rgba(0,0,0,.35); pointer-events: none; }
`;

/* ============================== Networking ============================== */
function createNet(game, sendToHost) {
  const handlers = new Map(); const joinFns = new Set(), leaveFns = new Set();
  let id = 'p_' + Math.random().toString(36).slice(2, 9), players = [], joined = false, ws = null, bc = null;
  const emit = (msg, from) => { if (!msg || typeof msg.type !== 'string') return; for (const fn of handlers.get(msg.type) || []) try { fn(msg.data, from); } catch (e) { game.reportError(e, 'net'); } for (const fn of handlers.get('*') || []) try { fn(msg.type, msg.data, from); } catch (e) { game.reportError(e, 'net'); } };
  const setPeers = (list) => { const before = new Set(players.map((p) => p.id)); players = list; const now = new Set(list.map((p) => p.id)); for (const p of list) if (!before.has(p.id) && p.id !== id) joinFns.forEach((f) => f(p)); for (const b of before) if (!now.has(b)) leaveFns.forEach((f) => f({ id: b })); };
  const api = {
    get id() { return id; }, get players() { return players; }, get connected() { return joined; },
    join(room) {
      if (joined) return; joined = true; room = String(room || game.sceneId);
      const name = game.settings.playerName || 'Player';
      if (sendToHost) sendToHost({ type: 'net', op: 'join', room, name });
      else if (game.settings.relayUrl) {
        const u = new URL(game.settings.relayUrl.replace(/^http/, 'ws')); u.searchParams.set('room', room); u.searchParams.set('id', id); u.searchParams.set('name', name);
        ws = new WebSocket(u); ws.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch { return; } if (m.t === 'peers') setPeers(m.peers); else if (m.t === 'msg' && m.from !== id) emit(m.data, m.from); };
        ws.onopen = () => setPeers([{ id, name, me: true }]);
      } else {
        bc = new BroadcastChannel('enterprise-game-' + room); bc.onmessage = (ev) => { const m = ev.data; if (m.hello && m.from !== id) { if (!players.some((p) => p.id === m.from)) setPeers([...players, { id: m.from, name: m.name }]); if (m.hello === 1) bc.postMessage({ hello: 2, from: id, name }); } else if (m.bye) setPeers(players.filter((p) => p.id !== m.from)); else if (m.from !== id) emit(m.data, m.from); };
        setPeers([{ id, name, me: true }]); bc.postMessage({ hello: 1, from: id, name }); addEventListener('beforeunload', () => bc.postMessage({ bye: 1, from: id }));
      }
    },
    send(type, data) { if (!joined) api.join(); const msg = { type, data }; if (sendToHost) sendToHost({ type: 'net', op: 'send', data: msg }); else if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'msg', data: msg })); else bc?.postMessage({ from: id, data: msg }); },
    on(type, fn) { if (!handlers.has(type)) handlers.set(type, new Set()); handlers.get(type).add(fn); return () => handlers.get(type).delete(fn); },
    onJoin(fn) { joinFns.add(fn); }, onLeave(fn) { leaveFns.add(fn); },
    // Share a player's position with everyone; other players appear as copies of `template` (defaults to the player).
    syncPlayer(entity, { template, rate = 15, color = true } = {}) {
      api.join(); const ghosts = new Map(); let acc = 0; const myColor = '#' + new THREE.Color().setHSL(Math.random(), 0.7, 0.55).getHexString();
      if (color) entity.setColor(myColor);
      // Spread players out a little so two people joining at the same spawn point do not start inside each other.
      entity.position.x += (Math.random() - 0.5) * 3; entity.position.z += (Math.random() - 0.5) * 3;
      api.on('__pose', (d, from) => {
        let g = ghosts.get(from);
        // Other players are trigger areas: scripts can tell when you touch them, but nobody gets shoved around by network lag.
        if (!g) { g = game.spawnCopy(template || entity, { position: d.p, physics: 'trigger', scripts: false }); g.name = d.n || 'Player'; if (d.c) g.setColor(d.c); g.tags.add('remote'); ghosts.set(from, g); g._target = new THREE.Vector3(); g._targetRot = 0; game.ui.message((d.n || 'A player') + ' joined', 1.5); }
        g._target.fromArray(d.p); g._targetRot = d.r; g._seen = game.time.elapsed;
      });
      api.onLeave((p) => { const g = ghosts.get(p.id); if (g) { g.destroy(); ghosts.delete(p.id); } });
      game.addUpdate((dt) => {
        acc += dt; if (acc >= 1 / rate) { acc = 0; api.send('__pose', { p: entity.position.toArray().map((v) => Math.round(v * 1000) / 1000), r: Math.round(entity.rotation.y * 1000) / 1000, c: myColor, n: game.settings.playerName }); }
        for (const [pid, g] of ghosts) { if (!g.alive) { ghosts.delete(pid); continue; } g.position.lerp(g._target, Math.min(1, dt * 12)); g.rotation.y += (g._targetRot - g.rotation.y) * Math.min(1, dt * 12); if (game.time.elapsed - g._seen > 6) { g.destroy(); ghosts.delete(pid); } }
      });
    },
    _receive(m) { if (m.op === 'peers') { id = m.id || id; setPeers(m.peers || []); } else if (m.op === 'msg') emit(m.data, m.from); },
  };
  return api;
}

/* ============================== Entities ============================== */
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
/** Grouped scenery lives on this layer: the camera and shadows skip it, clicks still find it. */
const INSTANCED_LAYER = 5;
const lookOf = (m) => [m.color?.r, m.color?.g, m.color?.b, m.emissive?.r, m.emissive?.g, m.emissive?.b, m.emissiveIntensity, m.opacity, m.map, m.visible, m.wireframe, m.transparent];
const sameLook = (m, l) => (!m.color || (m.color.r === l[0] && m.color.g === l[1] && m.color.b === l[2])) && (!m.emissive || (m.emissive.r === l[3] && m.emissive.g === l[4] && m.emissive.b === l[5])) && m.emissiveIntensity === l[6] && m.opacity === l[7] && m.map === l[8] && m.visible === l[9] && m.wireframe === l[10] && m.transparent === l[11];

class Entity {
  constructor(game, obj, rec) { this._g = game; this.object = obj; this.rec = rec; this.name = rec.name || ''; this.id = rec.id; this.tags = new Set(rec.tags || []); this.data = {}; this.alive = true; this.scripts = []; this._timers = []; obj.userData.entity = this; }
  get position() { return this.object.position; } set position(v) { setVec(this.object.position, v); }
  /** Particle effects only: start(), stop(), burst(count), configure({ rate, color, … }). */
  get particles() { return this.object.isEmitter ? this.object : null; }
  /** How deep it is in water (0 = dry, 1 = under). */
  get inWater() { return this.body?._wet || 0; }
  get rotation() { return this.object.rotation; } set rotation(v) { if (Array.isArray(v)) this.object.rotation.set(v[0] * DEG, v[1] * DEG, v[2] * DEG); else this.object.rotation.copy(v); }
  get scale() { return this.object.scale; } set scale(v) { typeof v === 'number' ? this.object.scale.setScalar(v) : setVec(this.object.scale, v); }
  get visible() { return this.object.visible; } set visible(v) { this.object.visible = !!v; }
  get body() { return this.object.userData.body || null; }
  get velocity() { return this.body ? this.body.velocity : (this._vel ||= new THREE.Vector3()); }
  set velocity(v) { setVec(this.velocity, v); }
  get angularVelocity() { return this.body ? this.body.angularVelocity : (this._angVel ||= new THREE.Vector3()); }
  get onGround() { return this.body ? this.body.onGround : this.position.y <= 0.001; }
  /** How it moves with physics: 'dynamic' (falls and tumbles), 'kinematic' (moved by scripts), 'static' or 'none'. */
  get physics() { const b = this.body; return !b ? 'none' : !b.enabled ? 'none' : b.trigger ? 'trigger' : b.type; }
  setPhysics(type) {
    const b = this.body; if (!b) return false;
    if (type === 'none') { b.enabled = false; return true; }
    b.enabled = true; if (type === 'trigger') return false;
    this._g.physics.setType(b, type === 'falls' ? 'dynamic' : type); return true;
  }
  /** Spin it (degrees per second around x, y and z). Upright things only turn with their rotation. */
  spin(x, y = 0, z = 0) { if (x?.isVector3) ({ x, y, z } = x); const b = this.body; if (b && !b.upright) { b.angularVelocity.x += x * DEG; b.angularVelocity.y += y * DEG; b.angularVelocity.z += z * DEG; b.wake(); } }
  /** A push at a point (in the world): pushing off-center makes things spin. */
  pushAt(force, point) { const b = this.body; if (!b) return; b.applyImpulse(_v1.copy(force), point?.object ? point.position : point); }
  /** A steady push for this frame (call it every frame, like an engine or wind). */
  applyForce(x, y = 0, z = 0) { if (x?.isVector3) ({ x, y, z } = x); this.body?.applyForce(_v1.set(x, y, z)); }
  /** Tie this to another object (or to the world): { type: 'hinge' | 'ball' | 'rope' | 'spring' | 'fixed' | 'slider', point, axis, length }. */
  connect(other, o = {}) { return this._g.connect(this, other, o); }
  has(tag) { return this.tags.has(tag); }
  /** Walk/drive along the world x and z directions (each -1..1) at `speed` units per second. */
  move(x, z, speed = 5) {
    if (this._g.is2D) return this._move2D(x, z, speed);
    const b = this.body; const tx = x * speed, tz = z * speed;
    if (b && b.type === 'dynamic') { const ground = b.onGround, k = Math.min(1, this._g.time.dt * (ground ? 14 : 4)); const gv = ground ? b.groundVelocity : null; b.velocity.x += (tx + (gv?.x || 0) - b.velocity.x) * k; b.velocity.z += (tz + (gv?.z || 0) - b.velocity.z) * k; if (b.upright) b.grip = tx || tz ? 0 : 1; }
    else { this.position.x += tx * this._g.time.dt; this.position.z += tz * this._g.time.dt; }
  }
  /** 2D: moves across the screen (x) and, in a top view or without falling, up it (y). */
  _move2D(x, y, speed) {
    const b = this.body, g = this._g, top = g.view2D === 'top', dt = g.time.dt; const tx = (+x || 0) * speed, ty = (+y || 0) * speed;
    if (b && b.type === 'dynamic') { const ground = top || b.onGround, k = Math.min(1, dt * (ground ? 16 : 6)); const gv = !top && b.onGround ? b.groundVelocity : null; b.velocity.x += (tx + (gv?.x || 0) - b.velocity.x) * k; if (top) b.velocity.y += (ty - b.velocity.y) * k; }
    else { this.position.x += tx * dt; this.position.y += ty * dt; }
  }
  moveForward(amount) { this.position.addScaledVector(this.forward(), amount); }
  turn(degrees) { this.rotation.y += degrees * DEG; }
  jump(force = 7) { if (!this.onGround) return false; if (this.body) this.body.velocity.y = force; else this.position.y += 0.01; return true; }
  push(x, y = 0, z = 0) { if (x?.isVector3) ({ x, y, z } = x); const b = this.body; if (b) b.velocity.add(_v1.set(x, y, z).multiplyScalar(1 / b.mass)); }
  forward() { return new THREE.Vector3(0, 0, 1).applyQuaternion(this.object.quaternion); }
  lookAt(x, y, z) { const t = x?.object ? x.position : x?.isVector3 ? x : _v1.set(x, y, z); this.object.lookAt(t); }
  face(target, smooth = 1) { const t = target?.object ? target.position : target; if (this._g.is2D) { const dx = t.x - this.position.x; if (Math.abs(dx) > 0.05) this.flipX = dx < 0; return; } /* 2D: looks left or right */ const a = Math.atan2(t.x - this.position.x, t.z - this.position.z); let d = a - this.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); this.rotation.y += d * Math.min(1, smooth); }
  distanceTo(o) { return this.position.distanceTo(o?.object ? o.position : o); }
  /**
   * Walk to an object (or its name), the player or a point (vec3), finding a way around walls. It keeps following an object
   * that moves. Returns true once it is there (then onArrive(target) runs). moveTo(null) or stopMoving() stops it.
   * o: { stopAt: how close counts as there (m), smart: false to walk straight at it }
   */
  moveTo(target, speed = 3, o = {}) {
    if (target == null || target === false) { this.stopMoving(); return false; }
    if (typeof target === 'string') { const t = this._g.sceneApi().find(target); if (!t) { this._g.warnOnce('moveTo: there is no object called “' + target + '”'); return false; } target = t; }
    const pt = target.object ? null : asPoint(target, this._g.is2D); if (!target.object && !pt) return false;
    const stopAt = Math.max(0.05, +o.stopAt || (target.object ? 1.2 : 0.4)); const t = target.object ? target : pt;
    if (pt && this._arrivedAt?.distanceToSquared(pt) < 1e-4 && this._gap(pt) <= stopAt) return true; // already there (onArrive ran)
    this._arrivedAt = null; const w = this._goal;
    const same = w && (target.object ? w.target === target : !w.target.object && w.target.distanceToSquared(pt) < 1e-4);
    if (same) Object.assign(w, { speed: +speed || 3, stopAt, smart: o.smart !== false });
    else this._goal = { target: t, speed: +speed || 3, stopAt, smart: o.smart !== false, arrived: false };
    return this._gap(target.object ? target.position : pt) <= stopAt;
  }
  /** Stop walking (after moveTo). */
  stopMoving() { const was = !!this._goal; this._goal = null; this._route = null; if (was) this._halt(); }
  /** The corners it is walking through now (after moveTo, or chasing), the last one where it is going. */
  get path() { const r = this._route; return r?.pts ? r.pts.slice(r.i).map((p) => p.clone()) : []; }
  /** How far it is from a point, the way that counts for arriving (in 3D: across the ground, if it is about level with it). */
  _gap(t) { const g = this._g, p = this.position; if (g.is2D) return g.view2D === 'top' ? Math.hypot(t.x - p.x, t.y - p.y) : Math.abs(t.x - p.x); return Math.hypot(t.x - p.x, t.z - p.z) + Math.max(0, Math.abs(t.y - p.y) - 1.5); }
  _halt() { const b = this.body; if (b?.type !== 'dynamic') return; b.velocity.x = 0; if (!this._g.is2D) b.velocity.z = 0; else if (this._g.view2D === 'top') b.velocity.y = 0; if (b.upright) b.grip = 1; }
  /** Each frame while it has somewhere to go (moveTo). */
  _walk(dt) {
    const w = this._goal; if (w.target.object && !w.target.alive) { this.stopMoving(); return; }
    const tp = w.target.object ? w.target.position : w.target;
    if (this._gap(tp) <= w.stopAt) {
      this._halt(); if (w.arrived) return; w.arrived = true;
      if (!w.target.object) { this._goal = null; this._route = null; this._arrivedAt = tp.clone(); }
      this._g.call(this, 'onArrive', w.target.object ? w.target : tp.clone()); return;
    }
    w.arrived = false; this._seek(w.target, w.speed, dt, w.smart);
  }
  /** One frame of walking toward an object or point: around walls when one is in the way (smart), else straight at it. */
  _seek(target, speed, dt, smart = true) {
    const g = this._g; const tp = target.object ? target.position : target; const side = g.is2D && g.view2D !== 'top';
    const wp = smart && !side ? this._waypoint(target, tp) : tp;
    if (wp === tp) { const d = this.directionTo(tp); this.move(d.x, g.is2D ? (side ? 0 : d.y) : d.z, speed); } // nothing in the way: straight at it
    else { const dx = wp.x - this.position.x, dy = g.is2D ? wp.y - this.position.y : wp.z - this.position.z, len = Math.hypot(dx, dy) || 1; this.move(dx / len, dy / len, speed); }
    this.face(wp, dt * 8);
  }
  /** Where to head now: the target itself when nothing is in the way, or the next corner of a way around. */
  _waypoint(target, tp) {
    const g = this._g; if (!g.physics || g.physics.frame < 1) return tp;
    const now = g.time.elapsed; let r = this._route;
    if (r) { if (this.position.distanceToSquared(r.from) > 0.0225) { r.from.copy(this.position); r.still = now; } else if (now - r.still > 1) { r.due = 0; r.still = now; } } // stuck for a second: look again
    const same = r && (target.object ? r.target === target : !r.target?.object && r.to.distanceToSquared(tp) < 1e-4);
    if (!same || now >= r.due || r.to.distanceToSquared(tp) > Math.max(1, r.len * 0.2) ** 2) { // new target, time to look again, or it went somewhere else
      const res = g.nav().route(this, tp);
      if (res === undefined) { if (!same) return tp; r.due = now + 0.05; } // enough searching this frame: next frame
      else {
        let len = 0, at = this.position; for (const q of res?.points || []) { len += at.distanceTo(q); at = q; }
        const tries = res?.cut ? (same ? (r.tries || 0) + 1 : 1) : 0; // a search cut short is tried again soon, then less often
        r = this._route = { target, to: tp.clone(), pts: res ? res.points : null, i: 0, partial: !!res?.partial, len, from: this.position.clone(), still: now, tries,
          due: now + (res?.direct ? 0.3 : res?.cut ? Math.min(1.6, 0.08 * 2 ** tries) : !res || res.partial ? 1.2 : 0.6) + Math.random() * 0.2 };
      }
    }
    if (!r.pts) return tp; // it cannot move from here: straight at it, as before
    const s = this.body?.size, reach = 0.3 + (s ? Math.min(0.2, Math.max(s.x, g.is2D ? s.y : s.z) * 0.125) : 0); // close enough to a corner to turn toward the next
    while (r.i < r.pts.length - 1 && this._gap(r.pts[r.i]) < reach) r.i++;
    return r.i === r.pts.length - 1 && !r.partial ? tp : r.pts[r.i];
  }
  directionTo(o) { return _v2.subVectors(o?.object ? o.position : o, this.position).normalize().clone(); }
  /** Health (with the Health behavior, enemies, or after setting it). */
  get health() { return this._hp ?? null; } set health(v) { setHealth(this._g, this, +v, Math.max(this._maxHp ?? 0, +v)); }
  get maxHealth() { return this._maxHp ?? null; } set maxHealth(v) { setHealth(this._g, this, Math.min(this._hp ?? +v, +v), +v); }
  /** Hurts it (returns true when something reacted); heal(n) gives health back. */
  damage(amount = 1, from = null) { return damage(this._g, this, amount, from); }
  heal(amount = 1) { return heal(this._g, this, amount); }
  get invincible() { return (this._invUntil || 0) > this._g.time.elapsed; }
  makeInvincible(seconds = 2) { invincible(this._g, this, seconds); }
  /** True while it touches another object (or stands in a trigger area). */
  isTouching(other) { return !!other?.body && this._g.physics.touching(this.body, other.body); }
  /** Turn on or off (doors open, lights switch, things appear); nothing = the other way. */
  activate(on) { activate(this._g, this, on); }
  /** Moves to another object (on top of it) or to a point. */
  teleport(to) { return teleport(this._g, this, typeof to === 'string' ? this._g.sceneApi().find(to) : to); }
  setColor(c) { this.object.traverse((m) => { if (m.isMesh && m.material?.color) { if (!m.userData.ownMat) { m.material = m.material.clone(); m.userData.ownMat = true; } m.material.color.set(c); if (m.material.map && !m.userData.keepMap) m.material.map = null; m.material.needsUpdate = true; } }); }
  setEmissive(c, intensity = 1) { this.object.traverse((m) => { if (m.isMesh && m.material?.emissive) { if (!m.userData.ownMat) { m.material = m.material.clone(); m.userData.ownMat = true; } m.material.emissive.set(c); m.material.emissiveIntensity = intensity; } }); }
  /**
   * Plays one of its animations by name or number, blending from the one before (fade, in seconds).
   * Calling it again with the clip already playing keeps it going, so it is safe to call every frame.
   * While a script's animation plays, "Animate as it moves" waits until it ends or stopAnimation().
   */
  playAnimation(which = 0, { loop = true, speed = 1, fade = 0.2, _auto = false } = {}) {
    if (this.rec.type === 'character') return this._playMotion(which, { loop: arguments[1]?.loop ?? false, speed });
    if (this.object.userData.sprite) { // a sprite's flipbook (each animation loops or not as set, unless told)
      if (!this._flip) { this._flip = new Flipbook(this.object); this._flip.entity = this; this._g.flips.add(this._flip); }
      const ok = this._flip.play(which, { loop: arguments[1]?.loop, speed }); if (ok) this._hold = !_auto; return ok;
    }
    if (this.rec.type === 'model' && !this.object.userData.modelLoaded) { this._queued = [which, arguments[1]]; if (!_auto) this._hold = true; return true; } // plays once the file is read
    const clips = this.object.userData.animations || []; const want = String(which).toLowerCase();
    const clip = typeof which === 'number' ? clips[which] : clips.find((c) => c.name === which) || clips.find((c) => c.name.toLowerCase() === want) || clips.find((c) => c.name.toLowerCase().includes(want));
    if (!clip) return false;
    if (!this._mixer) {
      this._mixer = new THREE.AnimationMixer(this.object.children.find((c) => !c.userData.id) || this.object); this._g.mixers.add(this._mixer);
      this._mixer.addEventListener('finished', (ev) => { if (ev.action !== this._action) return; this._hold = false; this._g.call(this, 'onAnimationEnd', ev.action.getClip().name); });
    }
    const a = this._mixer.clipAction(clip);
    if (a === this._action && a.isRunning()) { a.timeScale = speed; if (!_auto) this._hold = true; return true; }
    if (this._action && this._action !== a) this._action.fadeOut(fade);
    a.reset().setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop; a.timeScale = speed;
    if (fade > 0 && this._action) a.fadeIn(fade); a.play(); this._action = a; this._hold = !_auto; return true;
  }
  get animations() { return this.rec.type === 'character' ? Object.keys(CHAR_MOTIONS).filter((k) => !CHAR_MOTIONS[k].forward) : this.object.userData.sprite ? this.object.userData.sprite.clips.map((c) => c.name) : (this.object.userData.animations || []).map((c) => c.name); }
  /** The animation playing now (its name), or null. */
  get animation() { return this.rec.type === 'character' ? null : this._flip ? this._flip.name : this._action && this._action.enabled ? this._action.getClip().name : null; }
  /** How fast the animation plays: 1 is normal, 2 twice as fast, 0 holds it still. */
  get animationSpeed() { return this._flip ? this._flip.timeScale : this._action?.timeScale ?? 1; }
  set animationSpeed(v) { if (this._flip) this._flip.timeScale = +v || 0; else if (this._action) this._action.timeScale = +v || 0; }
  /** 2D: mirrored left to right (sprites face the way they move; other objects are mirrored). */
  /** Tile maps: the tile at a point of the world, x across and y up (-1: none). */
  tileAt(x, y) { const tm = this.object.userData.tilemap; if (!tm) return -1; const [cx, cy] = tm.cellAt(new THREE.Vector3(+x || 0, +y || 0, this.object.position.z)); return tm.get(cx, cy); }
  /** Tile maps: the name of the tile at a point ("Grass"), or null. */
  tileNameAt(x, y) { const t = this.tileAt(x, y); return t < 0 ? null : tileName(this.object.userData.tilemap.data, t); }
  /** Tile maps: puts a tile (its number or name) at a point of the world; -1 or null takes the tile away. */
  setTile(x, y, tile) {
    const tm = this.object.userData.tilemap; if (!tm) return false; const t = tile == null || tile === -1 ? -1 : tileIndex(tm.data, tile); if (t < 0 && tile != null && tile !== -1) return false;
    const [cx, cy] = tm.cellAt(new THREE.Vector3(+x || 0, +y || 0, this.object.position.z)); if (tm.set([[cx, cy, t]]) && this.body) this.body.rebuild(); return true;
  }
  get flipX() { const s = this.object.userData.sprite; return s ? s.flipX : this.object.scale.x < 0; }
  set flipX(v) { const s = this.object.userData.sprite; if (s) s.flipX = !!v; else this.object.scale.x = Math.abs(this.object.scale.x) * (v ? -1 : 1); }
  get flipY() { const s = this.object.userData.sprite; return s ? s.flipY : this.object.scale.y < 0; }
  set flipY(v) { const s = this.object.userData.sprite; if (s) s.flipY = !!v; else this.object.scale.y = Math.abs(this.object.scale.y) * (v ? -1 : 1); }
  /** Sprites: the frame of its picture shown now (setting it stops its animation). */
  get frame() { return this.object.userData.sprite?.frame ?? 0; }
  set frame(v) { const s = this.object.userData.sprite; if (!s) return; this._flip?.stop(); this._hold = true; s.setFrame(+v || 0); }
  /** Characters: play a motion once (wave, jump, dance…, or loop it), then go back to moving by themselves. */
  _playMotion(which, { loop = false, speed = 1 } = {}) {
    const want = String(which).toLowerCase().replace(/[^a-z]/g, ''); const names = Object.keys(CHAR_MOTIONS).filter((k) => !CHAR_MOTIONS[k].forward);
    const name = names.find((k) => k.toLowerCase() === want) || names.find((k) => CHAR_MOTIONS[k].label.toLowerCase().replace(/[^a-z]/g, '').includes(want)) || (want === 'walk' ? 'walkLoop' : want === 'run' ? 'runLoop' : null);
    if (!name) return false;
    const keys = motionKeys(name, readPose(this.object), { c: this.rec.character, length: CHAR_MOTIONS[name].whole ? 4 : 2 }).pose.map(([t, v, e]) => ({ t, v, e }));
    this._gesture = { keys, t: 0, end: keys[keys.length - 1].t, loop: loop || !!CHAR_MOTIONS[name].whole, speed }; return true;
  }
  /** Characters: hold a ready-made pose (a name like "cheer" or "sit") or your own { joint: [x, y, z] } angles. stopAnimation() lets it move again. */
  setPose(p) { if (this.rec.type !== 'character') return false; const pose = typeof p === 'string' ? (poseName(p) ? presetPose(this.rec.character, poseName(p)) : null) : p && typeof p === 'object' ? p : null; if (!pose) return false; this.autoAnimate = false; this._gesture = null; applyPose(this.object, pose); return true; }
  stopAnimation(fade = 0.2) { this._gesture = null; this.autoAnimate = this.rec.autoAnimate !== false; this._action?.fadeOut(fade); this._action = null; this._flip?.stop(); this._hold = false; this._queued = null; }
  /** Characters move their arms and legs by themselves (stand, walk, run, jump) from how they move. */
  _animate(dt) {
    const o = this.object, p = o.position; const last = this._lastPos || (this._lastPos = p.clone());
    const dx = p.x - last.x, dz = p.z - last.z, dy = p.y - last.y; last.copy(p);
    if (this.keysOn !== false && this.rec.keys?.pose?.length) return; // its keys pose it
    const g = this._gesture;
    if (g) { g.t += dt * g.speed; if (g.t > g.end) { if (g.loop) g.t %= Math.max(1e-3, g.end); else this._gesture = null; } if (this._gesture) { applyPose(o, evalChannel('pose', g.keys, g.t)); return; } }
    if (this.autoAnimate === false || dt <= 0) return;
    const size = o.scale.y || 1, speed = Math.min(15, Math.hypot(dx, dz) / dt / size);
    this._anim ||= new CharacterAnimator(this.rec.character);
    applyPose(o, this._anim.update(dt, { speed, grounded: this.body ? this.body.onGround : Math.abs(dy) < 1e-4, vy: this.body ? this.body.velocity.y : dy / dt }));
  }
  destroy() { this._g.destroyEntity(this); }
  clone(opts = {}) { return this._g.spawnCopy(this, opts); }
  every(seconds, fn) { this._timers.push({ every: seconds, t: seconds, fn }); }
  after(seconds, fn) { this._timers.push({ t: seconds, fn, once: true }); }
}
/** A point from a vector, [x, y, z] or { x, y, z } (null if it is none of those). */
function asPoint(v, flat) { if (v?.isVector3) return v; if (Array.isArray(v)) return new THREE.Vector3(+v[0] || 0, +v[1] || 0, flat ? 0 : +v[2] || 0); if (v && typeof v.x === 'number') return new THREE.Vector3(v.x, +v.y || 0, flat ? 0 : +v.z || 0); return null; }
function setVec(v, x) { if (Array.isArray(x)) v.fromArray(x); else if (x?.isVector3) v.copy(x); else if (x && typeof x === 'object') v.set(x.x ?? v.x, x.y ?? v.y, x.z ?? v.z); }

const HOOKS = ['start', 'update', 'onCollision', 'onTrigger', 'onTriggerExit', 'onClick', 'onKey', 'onMessage', 'onDestroy', 'onDamage', 'onDeath', 'onRespawn', 'onActivate', 'onAnimationEnd', 'onArrive'];
const API_NAMES = ['self', 'scene', 'input', 'time', 'ui', 'audio', 'camera', 'game', 'net', 'THREE', 'vec3', 'random', 'log', 'wait', 'every', 'after'];
export function compileScript(code, label = 'script') {
  const body = `"use strict";\n${code}\n;return {${HOOKS.map((k) => `${k}: typeof ${k} === 'function' ? ${k} : null`).join(', ')}};\n//# sourceURL=${String(label).replace(/[^\w.\- ]/g, '_')}.js`;
  return new Function(...API_NAMES, body); // eslint-disable-line no-new-func
}

/* ============================== The game ============================== */
export class Game {
  constructor(root, data, { host } = {}) {
    this.root = root; this.data = data; this.host = host || null; this.mixers = new Set(); this.flips = new Set(); this.extraUpdates = [];
    this.sceneId = data.scene.id; this.settings = { ...data.scene.settings };
    this.allScenes = [data.scene, ...(Array.isArray(data.scenes) ? data.scenes : [])]; // every scene game.goTo can open
    this.levels = (Array.isArray(data.levelIds) ? data.levelIds : []).map((id) => this.allScenes.find((s) => s.id === id)).filter(Boolean); if (!this.levels.length) this.levels = [data.scene]; // the levels, in order
    this.saveKey = 'enterprise-game:' + (data.scene.id || data.scene.name || 'game'); this.saveData = this.readSave();
    if (!document.getElementById('eg-style')) { const st = document.createElement('style'); st.id = 'eg-style'; st.textContent = STYLE; document.head.append(st); }
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio)); this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.shadowMap.enabled = true;
    this.renderer.info.autoReset = false; // counted per frame (all passes: shadows, the scene and post effects)
    root.append(this.renderer.domElement); this.canvas = this.renderer.domElement; this.canvas.tabIndex = 0; this.canvas.style.outline = 'none';
    this.prefsKey = 'enterprise-game-prefs:' + (data.scene.id || data.scene.name || 'game'); this.prefs = this.readPrefs();
    this.input = createInput(this.canvas, { controls: data.scene.settings?.controls, prefs: this.prefs }); this.audio = createAudio(data.assets || {}); this.ui = createUI(root);
    if (this.prefs.volume != null) this.audio.volume = this.prefs.volume;
    if (QUALITY[this.prefs.quality]) this.wantQuality = this.prefs.quality;
    this.net = createNet(this, host ? (m) => host.send(m) : null);
    this.time = { dt: 0, elapsed: 0, frame: 0, scale: 1 };
    this.state = {}; this._score = 0; this._lives = null; this.paused = false; this.ended = false; this.listeners = new Map();
    const unlock = () => this.audio.unlock(); addEventListener('pointerdown', unlock, { once: true }); addEventListener('keydown', unlock, { once: true });
    new ResizeObserver(() => this.resize()).observe(root);
    document.addEventListener('visibilitychange', () => { this._last = performance.now(); });
    this.canvas.addEventListener('click', (e) => this.handleClick(e));
    this.menu = setupMenu(this);
    setupTouchControls(this);
    // Controllers: say which kind joined; if the one being played with goes away mid-game, pause.
    addEventListener('gamepadconnected', (e) => { if (this.camera && !this.ended) this.ui.message(`${FAMILIES[padFamily(e.gamepad?.id)]?.label === 'Controller' ? 'Controller' : FAMILIES[padFamily(e.gamepad?.id)].label + ' controller'} connected`, 1.6); });
    addEventListener('gamepaddisconnected', (e) => { if (!this.camera || this.ended) return; this.ui.message(`${padName(e.gamepad?.id)} disconnected`, 2); if (this.input.device === 'controller' && this.time.elapsed > 0.5 && !this.input.pads.length) this.menu?.open(); });
  }
  log(...a) { this.host?.send({ type: 'log', level: 'info', text: a.map(fmt).join(' ') }); console.log(...a); }
  /** Saved progress (game.save / game.load): Enterprise keeps it while you test; exported games keep it in the browser. */
  /** The player's own settings (controls, graphics, sound): kept in the browser, or by Enterprise while testing. */
  readPrefs() {
    let p = {};
    if (this.data.bridge) p = { ...(this.data.prefs || {}) };
    else { try { p = JSON.parse(localStorage.getItem(this.prefsKey) || '{}') || {}; p.remaps = JSON.parse(localStorage.getItem('enterprise-controllers') || '{}') || {}; } catch { /* private browsing */ } }
    p.remaps ||= {}; p.families ||= {}; p.symbols ||= 'auto'; p.nintendo ||= this.data.scene.settings?.controls?.nintendo || 'position';
    return p;
  }
  savePrefs() {
    const { remaps, ...rest } = this.prefs;
    if (this.data.bridge) this.host?.send({ type: 'prefs', data: JSON.parse(JSON.stringify(this.prefs)) });
    else try { localStorage.setItem(this.prefsKey, JSON.stringify(rest)); localStorage.setItem('enterprise-controllers', JSON.stringify(remaps || {})); } catch { /* private browsing: kept until the page closes */ }
  }
  readSave() { if (this.data.bridge) return { ...(this.data.save || {}) }; try { return JSON.parse(localStorage.getItem(this.saveKey) || '{}') || {}; } catch { return {}; } }
  writeSave() {
    const json = JSON.stringify(this.saveData);
    if (json.length > 200000) throw new Error('Saved progress is too big: keep it under 200 KB');
    if (this.data.bridge) this.host?.send({ type: 'save', data: JSON.parse(json) }); else try { localStorage.setItem(this.saveKey, json); } catch { /* private browsing: progress lasts until the page closes */ }
  }
  /** An error shown once, not every frame (a script asking for something that is not there, over and over). */
  warnOnce(msg) { (this._warned ||= new Set()); if (this._warned.has(msg)) return; this._warned.add(msg); this.reportError(msg); }
  reportError(e, where) { const msg = `${where ? where + ': ' : ''}${e?.message || e}`; this.host?.send({ type: 'log', level: 'error', text: msg, stack: String(e?.stack || '').split('\n').slice(0, 4).join('\n') }); console.error(msg, e); }
  resize() {
    const w = this.root.clientWidth || innerWidth, h = this.root.clientHeight || innerHeight; this.renderer.setSize(w, h, false); this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    if (this.camera?.isOrthographicCamera) { const H = this.view2DHeight / 2, W = H * (w / h); Object.assign(this.camera, { left: -W, right: W, top: H, bottom: -H }); this.camera.updateProjectionMatrix(); } // 2D: as tall as set, as wide as the screen
    else if (this.camera) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    this.pipeline?.setSize(w, h);
  }

  async start() {
    const doc = this.data.scene;
    if (this.allScenes.some((d) => d.objects.some((o) => o.geometry?.kind === 'text'))) await loadFont(this.data.fontURL || './font.json');
    await loadPhysics();
    this.build(JSON.parse(JSON.stringify(doc)));
    this.resize(); this._last = performance.now();
    const loop = (t) => { this._raf = requestAnimationFrame(loop); const dt = Math.max(0, Math.min(0.05, (t - this._last) / 1000)); this._last = Math.max(this._last, t); this.frame(dt); }; // a frame's time can be earlier than the start after a slow build: never run the clock backwards
    this._raf = requestAnimationFrame(loop);
    this.host?.send({ type: 'ready' });
    if (this.data.title?.on) this.showTitle(this.data.title); else this.showHint();
  }
  showHint() {
    const hint = document.createElement('div'); hint.className = 'eg-hint' + (this.input.touch ? ' top' : ''); hint.textContent = this.hintText(); if (hint.textContent) { this.root.append(hint); setTimeout(() => (hint.style.opacity = '0'), 4500); setTimeout(() => hint.remove(), 5200); }
  }
  /**
   * The actions this game uses, with the names they have in it (a car's Jump is its brake), for hints, the pause menu
   * and the on-screen controls. { move: true } stands for moving (stick, WASD or the joystick).
   */
  usedActions() { return actionsInUse(this.data.scene, this.input.actions, { pauseMenu: !!this.menu?.enabled }); }
  /** The tip shown when a game starts, for the device in use: "Left stick to move · ✕ to jump" on a PlayStation controller. */
  hintText() {
    const b = this.data.scene.objects.flatMap((o) => (o.behaviors || []).map((x) => x.type));
    const dev = this.input.touch ? 'touch' : this.input.pads.length ? 'controller' : 'keyboard'; const gl = (id) => this.input.glyph(id, { device: dev }).text;
    if (b.includes('player2d') || (this.is2D && (b.includes('player') || b.includes('topdown')))) { // 2D
      if (this.view2D === 'top') return dev === 'touch' ? 'Use the joystick to move' : dev === 'controller' ? 'Left stick to move' : 'WASD or arrow keys to move';
      return dev === 'touch' ? 'Joystick to run · Jump button to jump' : dev === 'controller' ? `Left stick to run · ${gl('jump')} to jump` : `A and D or the arrow keys to run · ${gl('jump')} to jump`;
    }
    if (dev === 'touch') {
      if (b.includes('player')) return 'Joystick to move · Jump button to jump · drag the screen to look around';
      if (b.includes('topdown')) return 'Use the joystick to move';
      if (b.includes('car')) return 'Joystick to drive and steer · Brake button to brake';
    }
    if (dev === 'controller' && (b.includes('player') || b.includes('topdown') || b.includes('car'))) return b.includes('car') ? `Left stick to steer · right trigger to drive · ${gl('jump')} to brake · ${gl('reset')} to flip back over` : `Left stick to move · ${gl('jump')} to jump · right stick to look around`;
    if (b.includes('player')) return `WASD or arrow keys to move · ${gl('jump')} to jump · drag the mouse to look around`;
    if (b.includes('topdown')) return 'WASD or arrow keys to move';
    if (b.includes('car')) return `W and S to drive · A and D to steer · ${gl('jump')} to brake · ${gl('reset')} to flip back over`;
    return '';
  }

  build(doc) {
    this.doc = doc; this.scene = new THREE.Scene(); this.entities = []; this.byId = new Map(); this.pending = []; this.mixers.clear(); this.flips.clear(); this.extraUpdates = [];
    for (const em of this.emitters || []) em.dispose(); this.emitters = []; this.waters = []; resetSystems(this);
    for (const gr of this.instGroups || []) { gr.im.geometry.dispose(); gr.im.material.dispose(); gr.im.dispose(); } this.instGroups = [];
    for (const g of this.spawnGeo?.values() || []) g.dispose(); for (const m of this.spawnMat?.values() || []) m.dispose(); this.spawnGeo = new Map(); this.spawnMat = new Map();
    const s2 = doc.settings?.game2d; this.is2D = !!s2?.on; this.view2D = s2?.view === 'top' ? 'top' : 'side'; this.view2DHeight = Math.max(2, +s2?.height || 12);
    this.physics?.dispose(); this.physics = new Physics({ gravity: this.is2D && this.view2D === 'top' ? 0 : doc.settings?.gravity ?? -9.81, flat: this.is2D }); // a 2D game seen from above has nothing to fall toward
    this.physics.onCollision = (a, b, n, speed = 0) => { const ea = a.obj.userData.entity, eb = b.obj.userData.entity; if (ea && eb) { this.call(ea, 'onCollision', eb, { normal: n, speed }); this.call(eb, 'onCollision', ea, { normal: n.clone().negate(), speed }); if (ea.has('bullet')) this.bulletHit(ea, eb); if (eb.has('bullet')) this.bulletHit(eb, ea); if (speed > 5 && (isPlayer(ea) || isPlayer(eb)) && this.time.elapsed > 0.5) this.input.rumble(Math.min(1, (speed - 3) / 14), 0.12 + Math.min(0.2, speed / 80)); } }; // crashes are felt
    this.physics.onTrigger = (t, o) => { const et = t.obj.userData.entity, eo = o.obj.userData.entity; if (et && eo) { this.call(et, 'onTrigger', eo); this.call(eo, 'onTrigger', et); } };
    this.physics.onTriggerExit = (t, o) => { const et = t.obj.userData.entity, eo = o.obj.userData.entity; if (et && eo) { this.call(et, 'onTriggerExit', eo); this.call(eo, 'onTriggerExit', et); } };
    this.envCtx = { getAssetURL: (id) => this.data.assets?.[id]?.url }; this.env = setupEnvironment(this.scene, this.renderer, doc.settings, null, this.envCtx);
    const w = this.root.clientWidth || innerWidth, h = this.root.clientHeight || innerHeight;
    this.camera = this.is2D ? new THREE.OrthographicCamera(-1, 1, 1, -1, -1000, 1000) : new THREE.PerspectiveCamera(60, w / h, 0.05, 2000);
    const camRec = doc.objects.find((o) => o.type === 'camera' && o.camera?.main !== false);
    this.camRec = camRec || null; this.camKeysOff = false; // a keyed game camera plays its moves until a script takes the camera
    if (this.is2D) { // 2D: looks straight at the flat world, from a camera placed in the scene or else where the editor's view was
      const at = camRec ? camRec.position : doc.camera?.view2d?.target || [0, this.view2DHeight / 2 - 1];
      this.camera.position.set(at[0], at[1], 100); this.camRec = null;
    } else if (camRec) { this.camera.position.fromArray(camRec.position); this.camera.rotation.set(...camRec.rotation.map((v) => v * DEG)); this.camera.fov = camRec.camera?.fov || 60; this.camera.updateProjectionMatrix(); if (camRec.keys) applyAnimated(this.camera, camRec, 0); }
    else { this.camera.position.fromArray(doc.camera?.position || [6, 5, 8]); this.camera.lookAt(new THREE.Vector3().fromArray(doc.camera?.target || [0, 0, 0])); }
    this.camCtl = null; this.shake = { amount: 0, time: 0 };
    // Build objects in parent order.
    const ctx = { cages: false, getAssetURL: (id) => this.data.assets?.[id]?.url, onAsync: (o) => { // cages: no editor-only lines (smooth-preview cages, curves) in games
      if (!o) return; o.updateMatrixWorld(true); o.userData.body?.rebuild(); // pictures report in too (no object)
      const e = o.userData.modelLoaded && this.byId.get(o.userData.id); if (e?._queued) { const [w, opts] = e._queued; e._queued = null; e.playAnimation(w, opts); }
    } };
    const recs = doc.objects; const made = new Map();
    const make = (rec) => {
      if (made.has(rec.id)) return made.get(rec.id); const o = buildObject(rec, ctx); made.set(rec.id, o);
      const parent = rec.parent && recs.find((r) => r.id === rec.parent); (parent ? make(parent) : this.scene).add(o);
      if (o.isLight && o.target) this.scene.add(o.target);
      return o;
    };
    for (const rec of recs) { if (rec.type === 'camera') continue; make(rec); }
    this.scene.updateMatrixWorld(true);
    linkSkins(made); this.rigObjects = made; this.rigOn = hasRig(doc); // skins follow their joints; IK and constraints work every frame
    for (const rec of recs) { const o = made.get(rec.id); if (!o || rec.tags?.includes('template')) { if (o) o.visible = false; continue; } this.addEntity(o, rec); }
    for (const e of this.entities) if (e.rec.physics?.joint && e.body) this.jointFromRecord(e, e.rec.physics.joint);
    this.instanceScenery();
    this.killY = this.lowestPoint() - (this.is2D ? 5 : 25); // falling this far below the world means it fell off (in 2D: soon after leaving the screen)
    this.bounds2D = this.is2D ? this.levelBounds() : null;
    this.parallax = this.entities.filter((e) => e.rec.type === 'sprite' && e.rec.sprite?.parallax != null && !e.body); this._cam0 = this.camera.position.clone(); // drifts from where the view starts (as laid out in the editor)
    applyGameSettings(this, this.settings);
    applyTimeOfDay(this.scene, this.env); this.timeOfDay = this.env.sun.hours; this.dayMinutes = Math.max(0, +doc.settings?.dayMinutes || 0);
    this.applyGraphics();
    this.started = false;
  }
  addEntity(o, rec, { scripts = true } = {}) {
    const e = new Entity(this, o, rec); this.entities.push(e); this.byId.set(rec.id, e); e._home = o.position.clone(); e._homeQ = o.quaternion.clone();
    if (o.isEmitter) this.emitters.push(o); if (isWaterRecord(rec)) this.waters.push(e);
    if (rec.keys) applyAnimated(o, rec, 0); // start where the animation starts (the record holds the editor's playhead pose)
    this.addBody(e, rec);
    if (rec.type === 'character' && rec.autoAnimate === false) e.autoAnimate = false; // its scripts pose it
    if (scripts) {
      for (const b of rec.behaviors || []) { const inst = makeBehavior(this, e, b); if (inst) e.scripts.push(inst); }
      for (const s of rec.scripts || []) { if (!s.code?.trim() || s.enabled === false) continue; this.attachScript(e, s.code, `${rec.name || 'object'} - ${s.name || 'script'}`); }
      if (rec.graphCode) this.attachScript(e, rec.graphCode, `${rec.name || 'object'} - visual script`);
      if (rec.type === 'model') { const first = startClip(rec); if (first != null) e._autoplay = first; }
      if (rec.type === 'sprite') { const first = startAnim(rec); if (first != null) e._autoplay = first; }
    }
    this.pending.push(e); return e;
  }
  addBody(e, rec) {
    if (rec.type !== 'mesh' && rec.type !== 'model' && rec.type !== 'character' && rec.type !== 'sprite' && rec.type !== 'tilemap') return;
    if (rec.type === 'sprite' && rec.sprite?.parallax != null && (rec.physics?.body || 'auto') === 'auto') return; // scenery that drifts with the view
    if (rec.skin?.joints?.length && (rec.physics?.body || 'auto') === 'auto') return; // a skin bends with its joints: give the character's root a body instead
    let body = rec.physics?.body || 'auto';
    const hasPlayer = (rec.behaviors || []).some((b) => b.type === 'player' || b.type === 'topdown' || b.type === 'player2d' || b.type === 'chase' || b.type === 'enemy');
    const isCar = (rec.behaviors || []).some((b) => b.type === 'car');
    if (body === 'auto' && isWaterRecord(rec)) body = 'trigger'; // things go into water (it holds them up instead)
    if (body === 'auto') body = hasPlayer || isCar || (rec.behaviors || []).some((b) => b.type === 'explosive') ? 'dynamic' : (rec.behaviors || []).some((b) => TRIGGER_BEHAVIORS.has(b.type)) ? 'trigger' : (rec.behaviors || []).some((b) => b.type === 'patrol') || keyedMove(rec) ? 'kinematic' : rec.visible === false ? 'none' : 'static';
    if (body === 'none') return;
    const p = rec.physics || {};
    const shape = p.shape && p.shape !== 'auto' ? p.shape : rec.type === 'character' || (hasPlayer && rec.geometry?.kind !== 'sphere') ? 'capsule' : isCar ? 'box' : 'auto';
    const upright = p.upright ?? (hasPlayer || rec.type === 'character');
    if (rec.type === 'character') applyPose(e.object, {}); // measured standing straight, arms down (a raised arm should not make it wide)
    this.physics.add(e.object, { type: body === 'trigger' ? 'static' : body, trigger: body === 'trigger' || !!p.trigger, shape, mass: p.mass ?? 1, restitution: p.bounciness ?? (rec.geometry?.kind === 'sphere' && body === 'dynamic' ? 0.3 : 0.02), friction: p.friction ?? (hasPlayer ? 0.2 : 0.6), gravityScale: p.gravity ?? 1, upright, mass: p.mass ?? (isCar ? 10 : 1) });
    if (rec.type === 'character') { applyPose(e.object, rec.pose); if (rec.keys) applyAnimated(e.object, rec, 0); }
  }
  /** A joint saved on an object: { type, to (object id, empty = the world), point ('center', 'top', … or [x, y, z]), axis ('x' | 'y' | 'z'), limits, motor, length, stiffness, damping } */
  jointFromRecord(e, j) {
    const other = j.to ? this.byId.get(j.to) : null;
    if (j.to && !other) { this.reportError(new Error(`${e.name}: the object it is connected to is gone`), 'Joint'); return null; }
    return this.connect(e, other, { ...j, point: j.point || (j.type === 'rope' || j.type === 'spring' ? 'top' : 'center') });
  }
  /** Where a named point of an object is in the world ('center', 'top', 'bottom', 'left', 'right', 'front', 'back' or local [x, y, z]). */
  pointOf(e, where) {
    if (where?.isVector3) return where.clone(); if (where?.object) return where.position.clone();
    const o = e.object; o.updateMatrixWorld(true);
    if (Array.isArray(where)) return new THREE.Vector3().fromArray(where).applyMatrix4(o.matrixWorld);
    const box = new THREE.Box3(); const inv = new THREE.Matrix4().copy(o.matrixWorld).invert(); const tb = new THREE.Box3();
    o.traverse((m) => { if (m.isMesh && m.geometry && (m === o || !m.userData.rec)) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); tb.copy(m.geometry.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)); box.union(tb); } });
    if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    const c = box.getCenter(new THREE.Vector3()); const p = c.clone();
    const side = { top: ['y', 'max'], bottom: ['y', 'min'], right: ['x', 'max'], left: ['x', 'min'], front: ['z', 'max'], back: ['z', 'min'] }[where];
    if (side) p[side[0]] = box[side[1]][side[0]];
    return p.applyMatrix4(o.matrixWorld);
  }
  connect(e, other, o = {}) {
    const b = e.body; if (!b) { this.reportError(new Error(`${e.name} has no physics, so it cannot be connected`), 'Joint'); return null; }
    if (b.type !== 'dynamic' && (!other?.body || other.body.type !== 'dynamic')) this.physics.setType(b, 'dynamic'); // something has to be free to move
    const type = o.type || 'ball'; const stretchy = type === 'rope' || type === 'spring';
    const point = this.pointOf(e, o.point ?? (stretchy ? 'top' : 'center'));
    const axisName = typeof o.axis === 'string' ? o.axis : null; const axis = o.axis?.isVector3 ? o.axis.clone() : new THREE.Vector3(axisName === 'x' ? 1 : 0, !axisName || axisName === 'y' ? 1 : 0, axisName === 'z' ? 1 : 0).applyQuaternion(e.object.getWorldQuaternion(new THREE.Quaternion()));
    let point2;
    if (stretchy) point2 = o.point2 ? this.pointOf(other || e, o.point2) : other ? this.pointOf(other, 'center') : point.clone().add(new THREE.Vector3(0, o.length ?? 3, 0));
    const rec = this.physics.addJoint(b, other?.body || null, { type, point, point2, axis, limits: o.limits, motor: o.motor, length: o.length, stiffness: o.stiffness, damping: o.damping });
    if (rec && stretchy && o.visible !== false) this.drawLine(rec, e, other, point, point2);
    return rec ? { type, remove: () => { this.physics.removeJoint(rec); rec.line?.removeFromParent(); } } : null;
  }
  // Ropes and springs are drawn as a line between their ends.
  drawLine(rec, e, other, p1, p2) {
    const a1 = e.object.worldToLocal(p1.clone()), a2 = other ? other.object.worldToLocal(p2.clone()) : p2.clone();
    const geo = new THREE.BufferGeometry().setFromPoints([p1, p2]); const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: rec.type === 'spring' ? '#e8b04a' : '#c8c2b4' }));
    line.frustumCulled = false; line.userData.helper = true; this.scene.add(line); rec.line = line;
    this.addUpdate(() => { if (!e.alive || !rec.joint.isValid?.()) { line.removeFromParent(); return; } const pos = geo.attributes.position; const w1 = e.object.localToWorld(_v1.copy(a1)); pos.setXYZ(0, w1.x, w1.y, w1.z); const w2 = other ? other.object.localToWorld(_v2.copy(a2)) : a2; pos.setXYZ(1, w2.x, w2.y, w2.z); pos.needsUpdate = true; });
  }
  attachScript(e, code, label) {
    try {
      const factory = compileScript(code, label);
      const g = this; const timerApi = { every: (s, fn) => e.every(s, fn), after: (s, fn) => e.after(s, fn) };
      const inst = factory(e, this.sceneApi(), this.input, this.time, this.ui, this.audio, this.cameraApi(), this.gameApi(), this.net, THREE, (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), rand, (...a) => g.log(`[${e.name}]`, ...a), (s) => new Promise((r) => e.after(s, r)), timerApi.every, timerApi.after);
      inst._label = label; e.scripts.push(inst);
    } catch (err) { this.reportError(err, `Script "${label}" has an error`); }
  }
  /** Finds ways around walls (see pathfind.js); a new one for each level and restart. */
  nav() { if (!this._nav || this._nav.physics !== this.physics) this._nav = new NavGrid(this); return this._nav; }
  call(e, hook, ...args) {
    if (!e.alive) return;
    for (const s of e.scripts) { const fn = s[hook]; if (!fn || s._dead) continue; try { const r = fn.apply(s, args); if (r?.catch) r.catch((err) => this.reportError(err, s._label)); } catch (err) { s._errors = (s._errors || 0) + 1; this.reportError(err, s._label || e.name); if (s._errors > 3) { s._dead = true; this.reportError(new Error('Stopped this script after repeated errors.'), s._label); } } }
  }
  /** The tile maps of the game, the one in front first. */
  tilemaps() { return this.entities.filter((e) => e.alive && e.object.userData.tilemap).sort((a, b) => b.position.z - a.position.z); }
  sceneApi() {
    if (this._sceneApi) return this._sceneApi; const g = this;
    return (this._sceneApi = {
      find: (name) => g.entities.find((e) => e.alive && (e.name === name || e.name.toLowerCase() === String(name).toLowerCase())) || null,
      /** The corners of the shortest way around walls from an object or point to another (ending there), or null when there is no way. Not in 2D games seen from the side. { radius, height }: the walker's size, if `from` is a point. */
      findPath: (from, to, o = {}) => {
        if (g.is2D && g.view2D !== 'top') return null;
        const a = from?.object ? from.position : asPoint(from, g.is2D), b = to?.object ? to.position : asPoint(to, g.is2D); if (!a || !b) return null;
        const nav = g.nav(); const opt = { ...o, budget: false };
        const res = from?.object ? nav.route(from, b, opt) : nav.find(null, a, b, g.is2D ? opt : { ...opt, feet: nav.floor(a) ?? a.y, goalFeet: nav.floor(b) ?? b.y });
        return res && !res.partial ? res.points.map((q) => q.clone()) : null;
      },
      findAll: (tagOrName) => g.entities.filter((e) => e.alive && (e.has(tagOrName) || e.name === tagOrName)),
      get entities() { return g.entities.filter((e) => e.alive); },
      get player() { return g.entities.find((e) => e.alive && (e.has('player') || (e.rec.behaviors || []).some((b) => b.type === 'player' || b.type === 'topdown' || b.type === 'player2d'))) || null; },
      spawn: (what, opts = {}) => g.spawn(what, opts),
      /** 2D: the tile at a point of the world on any tile map (the one in front first), -1 for none. */
      tileAt: (x, y) => { for (const e of g.tilemaps()) { const t = e.tileAt(x, y); if (t >= 0) return t; } return -1; },
      tileNameAt: (x, y) => { for (const e of g.tilemaps()) { const n = e.tileNameAt(x, y); if (n) return n; } return null; },
      /** 2D: true where a solid tile blocks the way (on a tile map things touch; scenery tiles and background maps don't count). */
      solidAt: (x, y) => g.tilemaps().some((e) => { if (!e.body) return false; const t = e.tileAt(x, y); return t >= 0 && isSolidTile(e.object.userData.tilemap.data, t); }),
      /** 2D: puts a tile on a tile map (the one named, or the one on the play layer). */
      setTile: (x, y, tile, map) => { const list = g.tilemaps(); const e = (map && list.find((m) => m.name === map || m.name.toLowerCase() === String(map).toLowerCase())) || list.find((m) => Math.abs(m.position.z) < 0.25) || list[0]; return e ? e.setTile(x, y, tile) : false; },
      raycast: (from, dir, dist = 100) => { const h = g.physics.raycast(from?.object ? from.position.clone().add(new THREE.Vector3(0, 0.1, 0)) : from, dir, dist, { ignore: from?.body }); return h ? { entity: h.body.obj.userData.entity, point: h.point, normal: h.normal, distance: h.distance } : null; },
      get gravity() { return g.physics.gravity.y; }, set gravity(v) { g.physics.gravity.y = v; },
      get timeOfDay() { return g.env?.timed ? g.timeOfDay : null; }, set timeOfDay(h) { g.setTimeOfDay(+h || 0); },
      get dayLength() { return g.dayMinutes || 0; }, set dayLength(minutes) { g.dayMinutes = Math.max(0, +minutes || 0); },
      get look() { return g.look ?? g.doc.settings?.look ?? 'natural'; }, set look(v) { g.look = LOOKS[v] ? v : 'natural'; g.applyGraphics(); },
      explode: (at, o = {}) => { const p = at?.object ? at.position.clone() : at?.isVector3 ? at.clone() : new THREE.Vector3().fromArray(toArr(at)); return explosion(g, p, { ...o, source: o.source || (at?.object ? at : null) }); },
      activate: (name, on) => { const e = typeof name === 'string' ? g.sceneApi().find(name) : name; if (e) activate(g, e, on); return !!e; },
      burst: (preset, at, o = {}) => g.burst(preset, at, o),
      overlap: (at, radius = 1) => { const p = at?.object ? at.position : at; return g.physics.overlapSphere(p, radius).map((b) => b.obj.userData.entity).filter((x) => x && x !== at); },
      get three() { return g.scene; },
    });
  }
  gameApi() {
    if (this._gameApi) return this._gameApi; const g = this;
    return (this._gameApi = {
      /** A 2D game (Scene settings ▸ 2D or 3D), and which way it is seen: 'side' or 'top'. */
      get is2D() { return !!g.is2D; }, get view2D() { return g.is2D ? g.view2D : null; },
      get score() { return g._score; },
      set score(v) { g._score = v; if (g.sys?.best != null && v > g.sys.best) { g.sys.best = v; g.saveData.best = v; g.writeSave(); } g.ui.text('__score', 'Score: ' + v + (g.sys?.best != null ? '  ·  Best: ' + g.sys.best : ''), { x: 16, y: 14 }); },
      get lives() { return g._lives; }, set lives(v) { g._lives = v; g.ui.text('__lives', '♥ ' + v, { right: 16, y: 14 }); if (v <= 0) g.gameApi().over('Out of lives!'); },
      state: g.state,
      over: (msg = 'Game over') => g.end(false, msg), win: (msg = 'You win!') => g.end(true, msg),
      /** Levels: this level's number (1 for the first; 0 when this scene is not one of the levels), its name, and every level's name. */
      get level() { return g.levelIndex() + 1; }, get levelName() { return g.doc?.name || ''; }, get levels() { return g.levels.map((s) => s.name); },
      get hasNextLevel() { return !!g.nextLevelDoc(); },
      /** Goes to the next level (the score, lives and game.state carry on). After the last level the player wins. */
      nextLevel: (msg) => { const d = g.nextLevelDoc(); if (d) return g.goTo(d); g.end(true, msg || 'You finished the game!'); return false; },
      /** Goes to another scene of the game, by its name or a level number. */
      goTo: (which) => g.goTo(which),
      restart: () => g.restart(), pause: () => { g.paused = true; }, resume: () => { g.paused = false; },
      get paused() { return g.paused; },
      emit: (evt, data) => { for (const fn of g.listeners.get(evt) || []) try { fn(data); } catch (e) { g.reportError(e, evt); } },
      on: (evt, fn) => { if (!g.listeners.has(evt)) g.listeners.set(evt, new Set()); g.listeners.get(evt).add(fn); },
      get time() { return g.time.elapsed; },
      get quality() { return g.qualityName; }, set quality(v) { g.setQuality(v); },
      give: (name, n = 1) => give(g, name, n), has: (name) => has(g, name), take: (name, n = 1) => take(g, name, n),
      get items() { return Object.fromEntries(g.sys.items); },
      get checkpoint() { return g.sys.checkpoint?.position.clone() || null; }, set checkpoint(v) { g.sys.checkpoint = v ? { entity: v.object ? v : null, position: v.object ? v.position.clone() : v.isVector3 ? v.clone() : new THREE.Vector3().fromArray(toArr(v)) } : null; },
      respawn: () => { const pl = g.sceneApi().player; if (pl) respawn(g, pl); },
      save(key, value) {
        let v; try { v = key && typeof key === 'object' ? JSON.parse(JSON.stringify(key)) : value === undefined ? undefined : JSON.parse(JSON.stringify(value)); } catch { throw new Error('game.save keeps numbers, words, true/false, lists and simple objects'); }
        if (key && typeof key === 'object') Object.assign(g.saveData, v); else if (v === undefined) delete g.saveData[String(key)]; else g.saveData[String(key)] = v;
        g.writeSave();
      },
      load(key, fallback = null) { if (key == null) return JSON.parse(JSON.stringify(g.saveData)); const v = g.saveData[String(key)]; return v === undefined ? fallback : JSON.parse(JSON.stringify(v)); },
      clearSave() { g.saveData = {}; g.writeSave(); if (g.sys?.best != null) g.sys.best = 0; }, // the best score starts again from the next point
      get timeLeft() { return g.sys.timeLeft; }, set timeLeft(v) { g.sys.timeLeft = v > 0 ? +v : null; if (!(v > 0)) g.ui.remove('__timer'); else g.sys.lastTimer = ''; },
    });
  }
  cameraApi() {
    if (this._camApi) return this._camApi; const g = this;
    return (this._camApi = {
      follow: (e, o = {}) => { if (g.is2D) return g._camApi.follow2D(e, o); g.camKeysOff = true; g.camCtl = { mode: 'follow', target: e, distance: o.distance ?? 7, height: o.height ?? 3, yaw: o.yaw ?? Math.atan2(g.camera.position.x - e.position.x, g.camera.position.z - e.position.z), pitch: o.pitch ?? 0.35, smooth: o.smooth ?? 8, mouse: o.mouse !== false }; },
      firstPerson: (e, o = {}) => { g.camKeysOff = true; g.camCtl = { mode: 'first', target: e, height: o.height ?? 0.6, yaw: e.rotation.y + Math.PI, pitch: 0 }; e.object.traverse((m) => { if (m.isMesh) m.layers.set(1); }); },
      chase: (e, o = {}) => { if (g.is2D) return g._camApi.follow2D(e, o); g.camKeysOff = true; g.camCtl = { mode: 'chase', target: e, distance: o.distance ?? 8, height: o.height ?? 3.2, smooth: o.smooth ?? 4 }; },
      topDown: (e, o = {}) => { if (g.is2D) return g._camApi.follow2D(e, o); g.camKeysOff = true; g.camCtl = { mode: 'top', target: e, height: o.height ?? 14, tilt: o.tilt ?? 6, smooth: o.smooth ?? 6 }; },
      /** 2D games: keep it in view, looking a little ahead of where it runs, inside the level (left, right and below). */
      follow2D: (e, o = {}) => { g.camKeysOff = true; g.camCtl = { mode: 'follow2d', target: e, smooth: o.smooth ?? 6, ahead: o.ahead ?? (g.view2D === 'top' ? 1 : 2), up: o.up ?? (g.view2D === 'top' ? 0 : 1.2), lead: new THREE.Vector2(), bounds: o.bounds !== false }; },
      /** 2D: how close the view is (1 = as set in the scene; 2 = twice as close). */
      get zoom() { return g.camera.zoom ?? 1; }, set zoom(v) { g.camera.zoom = Math.max(0.05, Math.min(20, +v || 1)); g.camera.updateProjectionMatrix(); },
      fixed: (pos, look) => { g.camKeysOff = true; g.camCtl = null; setVec(g.camera.position, pos); if (g.is2D) { g.camera.position.z = 100; g.camera.rotation.set(0, 0, 0); return; } if (look) g.camera.lookAt(look?.object ? look.position : new THREE.Vector3().fromArray?.(look) || look); },
      lookAt: (x, y, z) => g.camera.lookAt(x?.object ? x.position : x?.isVector3 ? x : new THREE.Vector3(x, y, z)),
      shake: (amount = 0.3, seconds = 0.3) => { g.shake = { amount, time: seconds, total: seconds }; },
      get position() { return g.camera.position; }, get yaw() { return g.camCtl?.yaw ?? 0; },
      get fov() { return g.camera.fov; }, set fov(v) { g.camera.fov = v; g.camera.updateProjectionMatrix(); },
      forward: () => { if (g.is2D) return g.view2D === 'top' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0); const f = new THREE.Vector3(); g.camera.getWorldDirection(f); f.y = 0; return f.normalize(); }, // 2D: up the screen (seen from above) or to the right
      right: () => { if (g.is2D) return new THREE.Vector3(1, 0, 0); const f = new THREE.Vector3(); g.camera.getWorldDirection(f); f.y = 0; f.normalize(); return new THREE.Vector3(-f.z, 0, f.x); },
      get three() { return g.camera; },
    });
  }
  addUpdate(fn) { this.extraUpdates.push(fn); }
  spawn(what, opts = {}) {
    if (typeof what !== 'string' && what?.object) return this.spawnCopy(what, opts);
    const lower = String(what).toLowerCase(); // a shape name ("sphere") makes that shape unless an object is called exactly that
    const tmpl = this.entities.find((e) => e.name === what) || (!PRIMITIVES[what] && this.entities.find((e) => e.name.toLowerCase() === lower)) || (this.doc.objects.find((r) => r.name === what) && { rec: this.doc.objects.find((r) => r.name === what) });
    if (tmpl) return this.spawnCopy(tmpl, opts);
    if (!PRIMITIVES[what]) { this.reportError(new Error(`Nothing called "${what}" to spawn. Use a shape (box, sphere, …) or the name of an object.`), 'spawn'); return null; }
    const rec = newRecord(what, { color: opts.color, params: opts.params, physics: { body: opts.physics || 'dynamic' } });
    rec.position = opts.position ? toArr(opts.position) : [0, 5, 0]; if (opts.scale) rec.scale = typeof opts.scale === 'number' ? [opts.scale, opts.scale, opts.scale] : toArr(opts.scale);
    if (opts.name) rec.name = opts.name; if (opts.tags) rec.tags = [...opts.tags];
    return this.instantiate(rec, opts);
  }
  spawnCopy(src, opts = {}) {
    const rec = JSON.parse(JSON.stringify(src.rec)); rec.id = 'obj_' + Math.random().toString(36).slice(2, 10); rec.tags = (rec.tags || []).filter((t) => t !== 'template'); rec.visible = true; rec.parent = null;
    if (opts.position) rec.position = toArr(opts.position); else if (src.object) rec.position = src.position.toArray();
    if (src.object) { rec.rotation = [src.rotation.x / DEG, src.rotation.y / DEG, src.rotation.z / DEG]; }
    if (opts.physics) rec.physics = { ...(rec.physics || {}), body: opts.physics };
    if (opts.name) rec.name = opts.name; if (opts.scripts === false) { rec.behaviors = []; rec.scripts = []; rec.graphCode = null; }
    if (opts.color) rec.material = { ...(rec.material || {}), color: opts.color, preset: undefined };
    return this.instantiate(rec, opts);
  }
  instantiate(rec, opts) {
    const o = buildObject(rec, { cages: false, getAssetURL: (id) => this.data.assets?.[id]?.url }); this.scene.add(o); o.updateMatrixWorld(true);
    if (o.isMesh && rec.type === 'mesh' && rec.geometry?.kind !== 'text') { // copies share their shape and look (no new upload per bullet)
      const gk = geometryCacheKey(rec), mk = JSON.stringify(rec.material || {});
      const g = this.spawnGeo.get(gk); if (g) { o.geometry.dispose(); o.geometry = g; } else this.spawnGeo.set(gk, o.geometry); o.userData.sharedGeo = true;
      const m = this.spawnMat.get(mk); if (m && !Array.isArray(o.material)) { o.material.dispose(); o.material = m; } else this.spawnMat.set(mk, o.material);
    }
    const e = this.addEntity(o, rec, { scripts: opts.scripts !== false });
    if (opts.velocity && e.body) setVec(e.body.velocity, opts.velocity);
    return e;
  }
  destroyEntity(e) {
    if (!e.alive) return; this.call(e, 'onDestroy'); e.alive = false;
    if (e.body) this.physics.remove(e.body); e.object.parent?.remove(e.object);
    const drop = (list, x) => { const i = list.indexOf(x); if (i >= 0) list.splice(i, 1); };
    e.object.traverse((m) => { if (m.isEmitter) { m.dispose(); drop(this.emitters, m); } }); drop(this.waters, e);
    e.object.traverse((m) => { if (m.isMesh) { if (!m.userData.sharedGeo) m.geometry?.dispose?.(); if (m.userData.ownMat) m.material?.dispose?.(); } });
    const i = this.entities.indexOf(e); if (i >= 0) this.entities.splice(i, 1); this.byId.delete(e.id);
  }
  handleClick(e) {
    this.canvas.focus();
    if (this.input.mouse.locked) return;
    const r = this.canvas.getBoundingClientRect(); const p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(p, this.camera); ray.layers.enable(INSTANCED_LAYER);
    const hit = ray.intersectObjects(this.scene.children, true).find((h) => h.object.visible);
    let o = hit?.object; while (o && !o.userData.entity) o = o.parent;
    if (o) this.call(o.userData.entity, 'onClick', hit.point);
  }
  end(won, msg) {
    if (this.ended) return; this.ended = true; this._endedAt = performance.now(); this.audio.sfx(won ? 'win' : 'lose');
    const panel = document.createElement('div'); panel.className = 'eg-panel';
    panel.innerHTML = `<div><h1></h1><p></p><button type="button">Play again</button></div>`;
    panel.querySelector('h1').textContent = msg; panel.querySelector('p').textContent = this._score ? `Score: ${this._score}` : won ? 'Nice work!' : 'Give it another go.';
    panel.querySelector('button').onclick = () => this.restart();
    this.root.append(panel); this.endPanel = panel; this.input.unlockPointer();
    this.host?.send({ type: 'log', level: 'info', text: (won ? 'Win: ' : 'Game over: ') + msg });
  }
  /**
   * Quality level, the finished look (glow, contact shadows, color grading, smooth edges) and sun shadows that
   * follow the action. Runs again when a script or the player changes the quality or the look.
   */
  applyGraphics(recompile = false) {
    const w = this.root.clientWidth || innerWidth, h = this.root.clientHeight || innerHeight;
    const want = this.wantQuality || this.settings.quality || 'auto'; this.autoQuality = !QUALITY[want];
    if (!this.qualityName || !this.autoQuality || !recompile) this.qualityName = pickQuality(this.renderer, want);
    const q = applyQuality(this.renderer, this.qualityName, this.scene); this.basePixelRatio = this.renderer.getPixelRatio(); this.renderScale ??= 1;
    if (this.renderScale < 1) this.renderer.setPixelRatio(this.basePixelRatio * this.renderScale);
    this.shadowFollow = new ShadowFollower(this.scene, { area: q.shadowArea });
    this.pipeline?.dispose();
    const flat = this.is2D ? { ao: false, dof: false, sunRays: false, ...(this.doc.settings.game2d?.pixel ? { sharpen: 0 } : {}) } : {}; // 2D: no effects that need depth
    this.pipeline = createPipeline(this.renderer, this.scene, this.camera, { ...this.doc.settings, look: this.look ?? this.doc.settings?.look, ...flat }, { quality: this.qualityName, width: w, height: h, sky: !!this.env?.canTime, pixelArt: !!(this.is2D && this.doc.settings.game2d?.pixel) });
    this.pipeline.setScale(this.renderScale); this._sunLight = undefined;
    if (recompile) this.scene.traverse((m) => { if (m.material) for (const mt of [].concat(m.material)) mt.needsUpdate = true; }); // shadow filtering changed
    this.resize(); this._perf = null;
  }
  setQuality(name) { this.wantQuality = QUALITY[name] ? name : 'auto'; this.qualityName = null; this.renderScale = 1; this.applyGraphics(true); }
  /** Moves the sun (scenes with a time of day): sky, sunlight, shadows and stars follow. */
  setTimeOfDay(hours) {
    this.timeOfDay = ((hours % 24) + 24) % 24;
    let moved = false;
    if (this.env && !this.env.timed && this.env.canTime) { // a sky without a set time gets one, so scripts can change it
      const sm = this.renderer.shadowMap, keep = [sm.enabled, sm.type];
      this.env = setupEnvironment(this.scene, this.renderer, { ...this.env.settings, timeOfDay: this.timeOfDay }, this.env, this.envCtx);
      [sm.enabled, sm.type] = keep; moved = true;
    } else moved = this.env?.setTime(this.timeOfDay);
    if (moved) { applyTimeOfDay(this.scene, this.env); for (const it of this.shadowFollow?.items || []) if (it.light.userData.sunDir) it.dir.copy(it.light.userData.sunDir); }
  }
  /** Where sun shadows are sharpest: what the camera follows, else the player, else what the camera looks at. */
  /** Sun rays follow the sky's sun (warm at sunset, gone at night); background blur keeps what the camera follows sharp. */
  lensUpdate() {
    const pl = this.pipeline;
    if (pl.rays && this.env?.sun) {
      if (this._sunLight === undefined) { let best = null; this.scene.traverse((o) => { if (o.isDirectionalLight && (!best || (o.castShadow && !best.castShadow) || o.intensity > best.intensity)) best = o; }); this._sunLight = best; }
      const c = (this._sunColor ||= new THREE.Color()); if (this._sunLight) { c.copy(this._sunLight.color); const m = Math.max(c.r, c.g, c.b, 1e-3); c.multiplyScalar(1 / m); } else c.setRGB(1, 0.95, 0.85);
      const e = this.env.sun.elevation; const up = Math.min(1, Math.max(0, (e + 1) / 7));
      pl.setSun(this.env.sun.dir, c, up * up * (3 - 2 * up));
    }
    if (pl.dof) { const fixed = +this.settings.dofFocus; pl.setFocus(fixed > 0 ? fixed : this.camera.getWorldPosition(this._lensP ||= new THREE.Vector3()).distanceTo(this.shadowFocus())); }
  }
  shadowFocus() {
    const f = (this._focus ||= new THREE.Vector3()); const t = this.camCtl?.target;
    if (t?.object && t.alive !== false) return t.object.getWorldPosition(f);
    if (this.time.frame % 60 === 1 || this._focusEnt === undefined) this._focusEnt = this.sceneApi().player;
    if (this._focusEnt?.alive) return this._focusEnt.object.getWorldPosition(f);
    const d = this._fwd ||= new THREE.Vector3();
    return this.camera.getWorldPosition(f).addScaledVector(this.camera.getWorldDirection(d), Math.min(12, (this.shadowFollow?.items[0]?.area || 24) * 0.4));
  }
  /**
   * Scenery that repeats (the same shape and look, never moved by its own scripts) is drawn in one go: a forest of the
   * same tree costs one draw call instead of hundreds. The objects stay real: physics, clicks, scene.find, moving,
   * hiding, recoloring and removing them still work (one that gets its own look leaves the group and is drawn alone).
   */
  instanceScenery() {
    this._instCount = 0; if (this.settings.instancing === false) return;
    const groups = new Map();
    for (const e of this.entities) {
      const r = e.rec, o = e.object;
      if (r.type !== 'mesh' || !o.isMesh || o.isSkinnedMesh || o.morphTargetInfluences?.length || r.geometry?.kind === 'text' || r.behaviors?.length || r.graphCode || r.keys || r.anim?.length || isWaterRecord(r)) continue;
      if ((r.scripts || []).some((x) => x.code?.trim() && x.enabled !== false)) continue;
      if (e.body && (e.body.type !== 'static' || e.body.trigger)) continue;
      const mat = o.material; if (!mat || Array.isArray(mat) || mat.transparent || mat.transmission > 0) continue;
      const key = geometryCacheKey(r) + '|' + JSON.stringify(r.material || {}) + '|' + (o.castShadow ? 1 : 0) + (o.receiveShadow ? 1 : 0);
      let list = groups.get(key); if (!list) groups.set(key, (list = [])); list.push(e);
    }
    for (const list of groups.values()) {
      if (list.length < 3) continue;
      const first = list[0].object; const mat = first.material.clone(); // its own copy: a script changing one object's material never repaints the group
      const im = new THREE.InstancedMesh(first.geometry.clone(), mat, list.length);
      im.castShadow = first.castShadow; im.receiveShadow = first.receiveShadow; im.name = (list[0].name || 'Scenery') + ' (drawn together)'; im.raycast = () => {}; // clicks reach the objects themselves
      const grp = { im, members: [] };
      list.forEach((e, i) => {
        const o = e.object; o.updateWorldMatrix(true, false); im.setMatrixAt(i, o.matrixWorld);
        grp.members.push({ e, mesh: o, mask: o.layers.mask, last: o.matrixWorld.clone(), p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone(), out: false, hidden: false, geo: o.geometry, mat: o.material, look: lookOf(o.material) });
        o.layers.set(INSTANCED_LAYER); // not drawn by itself (or in shadows) while the group draws it; clicks still find it
      });
      im.computeBoundingSphere(); this.scene.add(im); this.instGroups.push(grp); this._instCount += list.length;
    }
  }
  /** Keeps grouped scenery in step with its objects (moved, hidden, removed or given their own look by scripts). */
  syncInstances() {
    const Z = (this._zeroM ||= new THREE.Matrix4().makeScale(0, 0, 0));
    for (const grp of this.instGroups) {
      let dirty = false;
      grp.members.forEach((m, i) => {
        if (m.out) return;
        const o = m.mesh;
        if (m.e.alive && (o.material !== m.mat || o.geometry !== m.geo || !sameLook(o.material, m.look))) { o.layers.mask = m.mask; m.out = true; grp.im.setMatrixAt(i, Z); dirty = true; this._instCount--; return; } // drawn by itself again
        let shown = m.e.alive; for (let p = o; shown && p; p = p.parent) if (!p.visible) shown = false;
        if (!shown) { if (!m.hidden) { grp.im.setMatrixAt(i, Z); m.hidden = true; dirty = true; } return; }
        if (o.parent === this.scene) { // the usual case: a quick look at where it is before any matrix math
          if (!m.hidden && o.position.equals(m.p) && o.quaternion.equals(m.q) && o.scale.equals(m.s)) return;
          m.p.copy(o.position); m.q.copy(o.quaternion); m.s.copy(o.scale); o.updateWorldMatrix(false, false);
        } else o.updateWorldMatrix(true, false); // inside something that may move
        if (m.hidden || !o.matrixWorld.equals(m.last)) { m.last.copy(o.matrixWorld); grp.im.setMatrixAt(i, m.last); m.hidden = false; dirty = true; }
      });
      if (dirty) { grp.im.instanceMatrix.needsUpdate = true; grp.im.computeBoundingSphere(); }
    }
  }
  /** The lowest point of the world's solid scenery (things below it by far have fallen off). */
  /** 2D: the area the camera keeps inside (left, right and bottom; above stays open for jumps): what is solid, or game2d.bounds [x0, y0, x1, y1]. */
  levelBounds() {
    const fixed = this.doc.settings?.game2d?.bounds; if (Array.isArray(fixed) && fixed.length === 4) return { x0: +fixed[0], y0: +fixed[1], x1: +fixed[2], y1: +fixed[3] };
    const box = new THREE.Box3(), b = new THREE.Box3();
    for (const e of this.entities) { if (!e.body || e.body.trigger || e.body.type === 'dynamic') continue; b.setFromObject(e.object); if (!b.isEmpty()) box.union(b); }
    if (box.isEmpty()) return null;
    return { x0: box.min.x, y0: box.min.y, x1: box.max.x, y1: this.view2D === 'top' ? box.max.y : Infinity }; // the camera stops at the world's edges (seen from above, at the top edge too)
  }
  lowestPoint() {
    const box = new THREE.Box3(), b = new THREE.Box3(); let any = false;
    for (const e of this.entities) { if (!e.body || e.body.type === 'dynamic' || e.body.trigger) continue; b.setFromObject(e.object); if (b.isEmpty()) continue; box.union(b); any = true; }
    return any ? Math.min(box.min.y, 0) : -35;
  }
  /** A bullet hit something: it hurts what has health (or breaks or sets off what reacts) and is used up. */
  bulletHit(bullet, other) {
    if (!bullet.alive || other === bullet.data.owner || other.has('bullet') || other.has('debris')) return;
    if (damage(this, other, bullet._damage ?? 1, bullet.data.owner || bullet)) { this.burst('hit', bullet.position, { count: 14 }); bullet.destroy(); }
  }
  /** Draws at a fraction of the screen's sharpness (automatic quality lowers it while a game runs slowly). */
  setRenderScale(scale) {
    this.renderScale = Math.min(1, Math.max(0.5, Math.round(scale * 10) / 10));
    this.renderer.setPixelRatio((this.basePixelRatio || this.renderer.getPixelRatio()) * this.renderScale); this.pipeline?.setScale(this.renderScale); this.resize();
  }
  /** Particles move on; finished one-off effects go away; weather stays over the camera. */
  updateEffects(dt) {
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const em = this.emitters[i];
      if (em.settings.follow === 'camera' && (!em.parent || em.parent.isScene)) { const c = this.camera.position; em.position.set(c.x, c.y + 10, c.z); }
      em.update(dt);
      if (em.done && em.temporary) { em.removeFromParent(); em.dispose(); this.emitters.splice(i, 1); }
    }
  }
  /** A one-off effect at a place or an object: 'explosion', 'sparks', 'splash', 'stars', 'confetti', … */
  burst(preset, at, o = {}) {
    const base = PARTICLE_PRESETS[preset] ? preset : 'stars'; const pr = PARTICLE_PRESETS[base];
    const p = at?.object ? at.object.getWorldPosition(new THREE.Vector3()) : at?.isVector3 ? at.clone() : new THREE.Vector3().fromArray(toArr(at || [0, 0, 0]));
    const em = new Emitter({ ...o, preset: base, burst: Math.max(1, Math.round(o.count ?? pr.burst ?? Math.max(10, (pr.rate || 40) * 0.6))) });
    em.temporary = true; em.position.copy(p); if (o.size) { em.settings.size = o.size; em.configure(em.settings); }
    this.scene.add(em); em.burst(); this.emitters.push(em); return em;
  }
  /** Water holds things up (they float and slow down) and splashes when something falls in. */
  applyWater(dt) {
    const gy = Math.abs(this.physics.gravity.y) || 9.81; const f3 = (this._wf ||= new THREE.Vector3());
    for (const w of this.waters) {
      if (!w.alive) continue;
      const box = (w._box ||= new THREE.Box3()); if (!w._boxed || w.body?.type === 'kinematic' || w.rec.keys) { box.setFromObject(w.object); w._boxed = true; }
      const top = box.max.y, bottom = box.max.y - box.min.y < 0.3 ? top - 500 : box.min.y; // a flat water surface is deep
      for (const b of this.physics.bodies) {
        if (b.type !== 'dynamic' || !b.enabled || b.trigger || !b.rb) continue;
        const p = b.obj.position;
        if (p.x < box.min.x || p.x > box.max.x || p.z < box.min.z || p.z > box.max.z || p.y < bottom) { if (b._wetBy === w) b._wet = 0; continue; }
        const half = Math.max(0.05, b.upright ? b.size.y / 2 : (b.size.x + b.size.y + b.size.z) / 6);
        const depth = top - (p.y - half); if (depth <= 0) { if (b._wetBy === w) b._wet = 0; continue; }
        const f = Math.min(1, depth / (2 * half)); const e = b.obj.userData.entity;
        const floats = e?.rec.physics?.floats ?? (b.upright ? 1.1 : 1.5); // over 1 floats, under 1 sinks slowly
        b.applyForce(f3.set(0, b.mass * gy * f * floats, 0));
        b.velocity.multiplyScalar(1 - Math.min(1, dt * 2.2 * f)); if (!b.upright) b.angularVelocity.multiplyScalar(1 - Math.min(1, dt * 3 * f));
        if (!b._wet && b.velocity.y < -2.5) this.burst('splash', new THREE.Vector3(p.x, top + 0.02, p.z), { count: Math.min(90, 20 + Math.round(-b.velocity.y * 6)) });
        b._wet = f; b._wetBy = w;
      }
    }
  }
  /**
   * Automatic quality keeps games smooth: when frames come too slowly it first draws a little less sharply, then turns
   * effects down a level; when there is room again it sharpens back up.
   */
  watchSpeed(dtReal) {
    if (!this.autoQuality || this.paused || this.ended || dtReal > 0.25 || document.hidden) { this._perf = null; return; }
    const a = (this._perf ||= { t: 0, n: 0, slow: 0, fast: 0 }); a.t += dtReal; a.n++;
    if (a.t < 1) return;
    const fps = a.n / a.t; a.t = 0; a.n = 0;
    if (this.time.elapsed < 1.5) return;
    if (fps < 48) {
      a.fast = 0;
      if (this.renderScale > 0.65) { this.setRenderScale(this.renderScale - 0.1); return; }
      if (++a.slow < 2) return; a.slow = 0;
      const i = QUALITY_ORDER.indexOf(this.qualityName); if (i <= 0) return;
      this.qualityName = QUALITY_ORDER[i - 1]; this.renderScale = 1; this.applyGraphics(true);
      this.host?.send({ type: 'log', level: 'info', text: `Graphics quality lowered to ${QUALITY[this.qualityName].label} to keep the game smooth.` });
    } else { a.slow = 0; if (fps >= 57 && this.renderScale < 1 && ++a.fast >= 3) { a.fast = 0; this.setRenderScale(this.renderScale + 0.1); } }
  }
  /** Which level this scene is (0 for the first), or -1 when it is not one of the game's levels. */
  levelIndex() { const id = this.doc?.id; return this.levels.findIndex((s) => s.id === id); }
  nextLevelDoc() { const i = this.levelIndex(); return i >= 0 ? this.levels[i + 1] || null : null; }
  /** Goes to another scene of the game (by name, level number or the scene itself), fading out and in. */
  goTo(which) {
    if (this._lv) return true; if (this.ended) return false; // already on the way
    let doc = null;
    if (which && typeof which === 'object') doc = this.allScenes.find((s) => s.id === which.id) || null;
    else if (typeof which === 'number' || /^\s*\d+\s*$/.test(String(which ?? ''))) doc = this.levels[Math.round(+which) - 1] || null;
    else { const w = String(which ?? '').trim().toLowerCase(); doc = this.allScenes.find((s) => s.id === which || (s.name || '').trim().toLowerCase() === w) || null; }
    if (!doc) { this.reportError(new Error(`There is no scene called “${which}” in this game. It has: ${this.allScenes.map((s) => s.name).join(', ')}`), 'game.goTo'); return false; }
    if (!this._fadeEl) { this._fadeEl = document.createElement('div'); this._fadeEl.className = 'eg-fade'; }
    const f = this._fadeEl; f.style.transition = 'none'; f.style.opacity = '0'; f.textContent = doc.name || ''; if (!f.isConnected) this.root.append(f);
    void f.offsetWidth; f.style.transition = ''; f.style.opacity = '1';
    this._lv = { doc, t0: performance.now(), built: false }; return true;
  }
  /** Builds another scene in place of this one. The score, lives and game.state carry on; keys and items stay in the level they were found in. */
  changeLevel(doc) {
    const base = this.data.scene.settings || {}; const keep = { score: this._score, lives: this._lives };
    this.settings = { ...doc.settings }; for (const k of ['controls', 'touchControls', 'playerName', 'relayUrl', 'saveBest']) if (base[k] !== undefined) this.settings[k] = base[k]; else delete this.settings[k]; // the game's own settings stay
    this.endPanel?.remove(); this.endPanel = null; this.ended = false;
    this.listeners.clear(); this.audio.stopAll(); this.ui.clear(); this.env?.dispose();
    this.scene.traverse((m) => { if (m.isMesh) { m.geometry?.dispose?.(); } });
    this._sceneApi = this._gameApi = this._camApi = null; this.time.elapsed = 0; this.time.frame = 0; this.look = undefined; this._focusEnt = undefined;
    const debug = !!this.debugMesh; this.debugMesh = null;
    this._carry = keep.lives != null; try { this.build(JSON.parse(JSON.stringify(doc))); } finally { this._carry = false; }
    const api = this.gameApi(); if (keep.score || this.sys?.best != null) api.score = keep.score; if (keep.lives != null) api.lives = keep.lives;
    if (debug) this.setDebug(true);
    const n = this.levelIndex(); this.host?.send({ type: 'log', level: 'info', text: (n >= 0 ? `Level ${n + 1}: ` : 'Scene: ') + (doc.name || '') });
  }
  showTitle(t) {
    const el = document.createElement('div'); el.className = 'eg-title';
    el.innerHTML = '<div><h1></h1><p class="sub"></p><button type="button">Play</button><p class="best"></p><p class="how"></p></div>';
    el.querySelector('h1').textContent = t.text || this.data.scene.name || 'Game';
    const sub = el.querySelector('.sub'); if (t.subtitle) sub.textContent = t.subtitle; else sub.remove();
    const best = el.querySelector('.best'); if (this.settings.saveBest && +this.saveData?.best > 0) best.textContent = 'Best score: ' + this.saveData.best; else best.remove();
    const btn = el.querySelector('button'); btn.onclick = () => this.closeTitle();
    this.root.append(el); this.titleEl = el; this._titleAt = performance.now(); this.titleHow(); setTimeout(() => btn.focus({ preventScroll: true }), 0);
    this.host?.send({ type: 'log', level: 'info', text: 'Title screen' });
  }
  /** How to start, for the device in use (a controller shows its own confirm button). */
  titleHow() {
    this._titleDev = this.input.device; const how = this.titleEl?.querySelector('.how'); if (!how) return;
    how.textContent = this.input.device === 'controller' ? `Press ${this.input.confirmLabel()} to start` : this.input.touch ? 'Tap Play to start' : 'Press Enter or Space to start';
  }
  closeTitle() {
    if (!this.titleEl) return; this.titleEl.remove(); this.titleEl = null; this.audio.unlock(); this.canvas.focus({ preventScroll: true });
    this.host?.send({ type: 'log', level: 'info', text: 'Play' }); this.showHint();
  }
  restart() {
    this._lv = null; if (this._fadeEl) { this._fadeEl.style.transition = 'none'; this._fadeEl.style.opacity = '0'; } this.settings = { ...this.data.scene.settings };
    this.endPanel?.remove(); this.endPanel = null; this.ended = false; this.paused = false; this._score = 0; this._lives = null; for (const k of Object.keys(this.state)) delete this.state[k];
    this.listeners.clear(); this.audio.stopAll(); this.ui.clear(); this.env?.dispose();
    this.scene.traverse((m) => { if (m.isMesh) { m.geometry?.dispose?.(); } });
    this._sceneApi = this._gameApi = this._camApi = null; this.time.elapsed = 0; this.time.frame = 0; this.look = undefined; this._focusEnt = undefined;
    const debug = !!this.debugMesh; this.debugMesh = null;
    this.build(JSON.parse(JSON.stringify(this.data.scene)));
    if (debug) this.setDebug(true);
  }
  frame(dtReal) {
    this.input._poll(dtReal);
    if (this.titleEl) { // the title screen: the level shows behind it, waiting for the player
      const nv = this.input.nav(); if (this._titleDev !== this.input.device) this.titleHow();
      if (performance.now() - this._titleAt > 300 && (nv.ok || nv.start)) this.closeTitle();
      this.input._endFrame(); this.updateCamera(dtReal); this.renderer.info.reset(); this.pipeline.render(dtReal); return;
    }
    if (this._lv) { // changing level: dark, then the next level, then light again
      const t = performance.now() - this._lv.t0;
      if (!this._lv.built && t >= 380) { this._lv.built = true; try { this.changeLevel(this._lv.doc); } catch (e) { this.reportError(e, 'Level'); } this._fadeEl.style.opacity = '0'; }
      if (t >= 760) this._lv = null;
      else if (!this._lv.built) { this.input._endFrame(); this.renderer.info.reset(); this.pipeline.render(0); return; }
    }
    if (this.menu?.tick(dtReal) || this.touchUI?.editing) { this.input._endFrame(); this.renderer.info.reset(); this.pipeline.render(0); return; } // paused behind the menu
    if (this.ended && this.endPanel && performance.now() - this._endedAt > 800 && (this.input.pressed('enter') || this.input.pressed('space'))) { this.input._endFrame(); this.restart(); return; } // Start, A, Enter or Space plays again
    const step = this.paused && this._step; if (step) this._step = false; // the editor's Step button: one frame while paused
    const dt = (this.paused && !step) || this.ended ? 0 : (step ? 1 / 60 : dtReal) * this.time.scale;
    this.time.dt = dt; this.time.elapsed += dt; this.time.frame++;
    if (this.pending.length) { const list = this.pending; this.pending = []; for (const e of list) { if (e._autoplay != null) e.playAnimation(e._autoplay, { loop: e.rec.clips?.loop !== false, speed: e.rec.clips?.speed ?? 1, fade: 0, _auto: true }); this.call(e, 'start'); } }
    if (dt > 0) {
      const st = animSettings(this.doc); const kt = st.loop ? this.time.elapsed % Math.max(1e-3, st.length) : Math.min(this.time.elapsed, st.length); // keyframe time
      for (const e of this.entities.slice()) {
        if (!e.alive) continue;
        this.call(e, 'update', dt);
        if (e._goal && e.alive) try { e._walk(dt); } catch (err) { e._goal = null; this.reportError(err, e.name); }
        if (e._timers.length) for (const t of e._timers.slice()) { t.t -= dt; if (t.t <= 0) { try { t.fn(); } catch (err) { this.reportError(err, e.name); } if (t.once) e._timers.splice(e._timers.indexOf(t), 1); else t.t += t.every; } }
        if (!e.body && e._vel && e._vel.lengthSq()) e.position.addScaledVector(e._vel, dt);
        if (e.rec.keys && e.keysOn !== false) applyAnimated(e.object, e.rec, kt);
        if (e.rec.anim?.length) applyAnimDelta(e, this.time.elapsed - dt, this.time.elapsed, e.keysOn !== false ? e.rec.keys : null);
      }
      if (this.rigOn) try { evaluateRig(this.rigObjects, this.doc, (o, r) => { const e = this.byId.get(r.id); if (r.keys && (!e || e.keysOn !== false)) applyAnimated(o, r, kt); }); } catch (err) { this.rigOn = false; this.reportError(err, 'rig'); }
      if (this.camRec?.keys && !this.camKeysOff && !this.camCtl) applyAnimated(this.camera, this.camRec, kt);
      for (const fn of this.extraUpdates) try { fn(dt); } catch (err) { this.reportError(err, 'update'); }
      if (this.waters.length) this.applyWater(dt);
      this.physics.step(dt);
      if (this.debugMesh) this.updateDebug();
      for (const e of this.entities) if (e.alive && e.rec.type === 'character') e._animate(dt);
      const killY = this.killY ?? -60;
      for (const e of this.entities) if (e.alive && e.position.y < killY && e.body?.type === 'dynamic' && e.body.enabled) { if (isPlayer(e)) playerDown(this, e, 'You fell!', { force: true }); else e.destroy(); }
      updateSystems(this, dt);
      for (const m of this.mixers) m.update(dt);
      for (const fb of this.flips) { if (!fb.entity.alive) { this.flips.delete(fb); continue; } const ended = fb.update(dt); if (ended) { fb.entity._hold = false; this.call(fb.entity, 'onAnimationEnd', ended); } }
      if (this.dayMinutes > 0 && this.env?.timed) this.setTimeOfDay(this.timeOfDay + (dt * 24) / (this.dayMinutes * 60));
      setWaterTime(this.time.elapsed);
    }
    if (this.emitters.length) this.updateEffects(dt);
    this.updateCamera(dtReal);
    this.audio.listen(this.camera, this.is2D);
    this.input._endFrame();
    if (this.shadowFollow?.items.length) this.shadowFollow.update(this.shadowFocus());
    if (this.instGroups.length) this.syncInstances();
    this.lensUpdate();
    this.renderer.info.reset(); this.pipeline.render(dtReal);
    this.watchSpeed(dtReal);
    if (this.time.frame % 30 === 0) this.host?.send({ type: 'stats', fps: Math.round(1 / Math.max(1e-3, dtReal)), entities: this.entities.length, physics: { ...this.physics.stats }, quality: this.qualityName, scale: this.renderScale, calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, instanced: this._instCount || 0 });
  }
  /** Outline every collision shape (Play window: "Show collision shapes"). */
  setDebug(on) {
    if (!on) { this.debugMesh?.removeFromParent(); this.debugMesh?.geometry.dispose(); this.debugMesh = null; return; }
    if (this.debugMesh) return;
    this.debugMesh = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthTest: false }));
    this.debugMesh.frustumCulled = false; this.debugMesh.renderOrder = 999; this.debugMesh.userData.helper = true; this.scene.add(this.debugMesh); this.updateDebug();
  }
  updateDebug() {
    const { vertices, colors } = this.physics.debugLines(); const g = this.debugMesh.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(vertices, 3)); g.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  }
  updateCamera(dt) {
    const c = this.camCtl, cam = this.camera; const m = this.input.mouse;
    if (c?.target && !c.target.alive) this.camCtl = null;
    if (c?.mode === 'follow') {
      if (c.mouse && (m.locked || m.left || m.right || m.stick)) { c.yaw -= m.dx * 0.005; c.pitch = Math.max(-0.2, Math.min(1.2, c.pitch + m.dy * 0.004)); }
      if (this.input.key('q')) c.yaw += dt * 2; if (this.input.key('e')) c.yaw -= dt * 2;
      c.distance = Math.max(2, Math.min(30, c.distance + m.wheel * 0.8));
      const t = c.target.position; const want = new THREE.Vector3(t.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.distance, t.y + c.height * 0.4 + Math.sin(c.pitch) * c.distance, t.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.distance);
      const blocked = this.keepCameraInFront(c.target, _v1.set(t.x, t.y + c.height * 0.25, t.z), want);
      cam.position.lerp(want, Math.min(1, dt * (blocked ? 18 : c.smooth))); cam.lookAt(t.x, t.y + c.height * 0.25, t.z);
    } else if (c?.mode === 'first') {
      if (m.locked || m.left || m.stick) { c.yaw -= m.dx * 0.0025; c.pitch = Math.max(-1.45, Math.min(1.45, c.pitch - m.dy * 0.0025)); }
      const t = c.target.position; cam.position.set(t.x, t.y + c.height, t.z); cam.rotation.set(c.pitch, c.yaw, 0, 'YXZ'); c.target.rotation.y = c.yaw + Math.PI;
      cam.layers.enable(0); cam.layers.disable(1);
    } else if (c?.mode === 'chase') {
      const t = c.target.position; const f = _v1.set(0, 0, 1).applyQuaternion(c.target.object.quaternion); f.y = 0; if (f.lengthSq() < 1e-4) f.set(0, 0, 1); f.normalize();
      c.distance = Math.max(3, Math.min(30, c.distance + m.wheel * 0.8));
      const want = _v2.set(t.x - f.x * c.distance, t.y + c.height, t.z - f.z * c.distance);
      const blocked = this.keepCameraInFront(c.target, _camHead.set(t.x, t.y + 0.8, t.z), want);
      cam.position.lerp(want, Math.min(1, dt * (blocked ? 18 : c.smooth))); cam.lookAt(t.x + f.x * 2, t.y + 0.8, t.z + f.z * 2);
    } else if (c?.mode === 'top') {
      const t = c.target.position; cam.position.lerp(new THREE.Vector3(t.x, t.y + c.height, t.z + c.tilt), Math.min(1, dt * c.smooth)); cam.lookAt(t);
    } else if (c?.mode === 'follow2d') {
      const t = c.target.position, v = c.target.body?.velocity || c.target.velocity || _v1.set(0, 0, 0); const top = this.view2D === 'top';
      const k = Math.min(1, dt * 2.5); // the look-ahead eases toward where it is heading
      c.lead.x += (THREE.MathUtils.clamp(v.x * 0.3, -c.ahead, c.ahead) - c.lead.x) * k; c.lead.y += ((top ? THREE.MathUtils.clamp(v.y * 0.3, -c.ahead, c.ahead) : 0) - c.lead.y) * k;
      const wx = t.x + c.lead.x, wy = t.y + c.up + c.lead.y; const s = Math.min(1, dt * c.smooth);
      cam.position.x += (wx - cam.position.x) * s;
      const fall = !top && v.y < -6; cam.position.y += (wy - cam.position.y) * (fall ? Math.min(1, dt * c.smooth * 2) : s); // keeps up with a fall
      cam.position.z = 100; cam.rotation.set(0, 0, 0);
      const b = c.bounds && this.bounds2D; if (b) { // stay inside the level
        const hw = (cam.right - cam.left) / 2 / cam.zoom, hh = (cam.top - cam.bottom) / 2 / cam.zoom;
        cam.position.x = b.x1 - b.x0 < hw * 2 ? (b.x0 + b.x1) / 2 : THREE.MathUtils.clamp(cam.position.x, b.x0 + hw, b.x1 - hw);
        if (b.y0 > -Infinity) cam.position.y = Math.max(cam.position.y, b.y0 + hh); if (b.y1 < Infinity) cam.position.y = Math.min(cam.position.y, Math.max(b.y0 + hh, b.y1 - hh));
      }
    }
    if (this.parallax?.length) { // 2D scenery far away drifts slower than the world (0 = stays with the screen, 1 = part of the world)
      const c0 = this._cam0 ||= cam.position.clone(); const dx = cam.position.x - c0.x, dy = cam.position.y - c0.y;
      for (const e of this.parallax) {
        const sp = e.rec.sprite; const k = 1 - Math.max(0, Math.min(1, +sp.parallax)); let x = e._home.x + dx * k;
        const rep = sp.repeat?.[0] || 1; if (rep > 1 && sp.endless !== false) { const tile = (sp.size?.[0] || 1) * Math.abs(e.object.scale.x || 1) / rep; x += Math.round((cam.position.x - x) / tile) * tile; } // a repeating picture never ends: it hops whole repeats to stay in view
        e.object.position.x = x; e.object.position.y = e._home.y + dy * k * (sp.parallaxY === false ? 0 : 1);
      }
    }
    if (this.shake.time > 0) { this.shake.time -= dt; const k = this.shake.amount * (this.shake.time / this.shake.total); cam.position.add(new THREE.Vector3((Math.random() - 0.5) * k, (Math.random() - 0.5) * k, (Math.random() - 0.5) * k)); }
  }
  /** Walls and scenery between the player and a following camera would hide the player: the camera moves in front of them. */
  keepCameraInFront(target, head, want) {
    if (!this.physics || this.camCtl?.through) return false;
    const dir = _camDir.subVectors(want, head); const dist = dir.length(); if (dist < 0.05) return false;
    const hit = this.physics.raycast(head, dir, dist + 0.3, { ignore: target.body, moving: false });
    if (!hit) return false;
    want.copy(head).addScaledVector(dir.multiplyScalar(1 / dist), Math.max(0.25, Math.min(dist, hit.distance - 0.3)));
    return true;
  }
  dispose() { cancelAnimationFrame(this._raf); this.audio.stopAll(); this.env?.dispose(); this.renderer.dispose(); }
}
const _camHead = new THREE.Vector3(), _camDir = new THREE.Vector3();
const toArr = (v) => (Array.isArray(v) ? v : v?.isVector3 ? v.toArray() : [v?.x || 0, v?.y || 0, v?.z || 0]);
const rand = (a, b) => { if (Array.isArray(a)) return a[Math.floor(Math.random() * a.length)]; if (a == null) return Math.random(); if (b == null) { b = a; a = 0; } return a + Math.random() * (b - a); };
const fmt = (v) => { if (v?.isVector3) return `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`; if (v instanceof Entity) return `[${v.name}]`; if (typeof v === 'object') { try { return JSON.stringify(v); } catch { return String(v); } } return String(v); };

// 3D-app animations (spin, float, …) applied as small per-frame changes so they combine with scripts and physics.
// keyed objects: moving with keys makes an automatic body kinematic, so moving platforms carry the player
const keyedMove = (rec) => !!(rec.keys && (rec.keys.position?.length || rec.keys.rotation?.length || rec.keys.scale?.length));
const LOOP_CH = { spin: 'rotation', bob: 'position', pulse: 'scale', orbit: 'position', sway: 'rotation' };
function applyAnimDelta(e, t1a, t1, keyed) {
  const o = e.object;
  for (const b of e.rec.anim) {
    const t0 = keyed?.[LOOP_CH[b.type]]?.length ? 0 : t1a; // keys reset that property every frame: add the loop's whole offset
    const sp = b.speed ?? (b.type === 'spin' ? 90 : b.type === 'orbit' ? 30 : b.type === 'pulse' ? 1 : 0.5);
    if (b.type === 'spin') o.rotation[b.axis || 'y'] += sp * DEG * (t1 - t0);
    else if (b.type === 'bob') o.position.y += (Math.sin(t1 * sp * Math.PI * 2) - Math.sin(t0 * sp * Math.PI * 2)) * (b.height ?? 0.25);
    else if (b.type === 'pulse') { const a = b.amount ?? 0.08; o.scale.multiplyScalar((1 + Math.sin(t1 * sp * Math.PI * 2) * a) / (1 + Math.sin(t0 * sp * Math.PI * 2) * a)); }
    else if (b.type === 'orbit') { const r = b.radius ?? 2; o.position.x += (Math.cos(t1 * sp * DEG) - Math.cos(t0 * sp * DEG)) * r; o.position.z += (Math.sin(t1 * sp * DEG) - Math.sin(t0 * sp * DEG)) * r; }
    else if (b.type === 'sway') o.rotation.z += (Math.sin(t1 * sp * Math.PI * 2) - Math.sin(t0 * sp * Math.PI * 2)) * (b.angle ?? 10) * DEG;
  }
}

/* ============================== Behavior implementations ============================== */
function makeBehavior(g, self, b) {
  if (g.is2D && (b.type === 'player' || b.type === 'topdown')) b = { type: 'player2d', ...(b.speed ? { speed: b.speed } : {}) }; // 2D: the same player, moving across the screen
  const p = { ...(BEHAVIORS[b.type]?.params || {}), ...b };
  const input = g.input, cam = () => g.cameraApi(), game = () => g.gameApi(), isPlayer = (o) => o && (o.has('player') || (o.rec.behaviors || []).some((x) => x.type === 'player' || x.type === 'topdown' || x.type === 'player2d'));
  switch (b.type) {
    case 'player': return {
      _label: 'Player behavior',
      start() { self.tags.add('player'); if (p.camera === 'first-person') cam().firstPerson(self); else if (p.camera !== 'fixed') cam().follow(self, { distance: 7, height: 3 }); },
      update(dt) {
        const ax = input.axis('horizontal'), az = input.axis('vertical');
        let dir;
        if (p.camera === 'fixed') dir = new THREE.Vector3(ax, 0, -az);
        else { const f = cam().forward(), r = cam().right(); dir = f.multiplyScalar(az).add(r.multiplyScalar(ax)); }
        if (dir.lengthSq() > 1) dir.normalize();
        const swim = self.inWater > 0.35; // in deep water: slower, and Space swims up
        const sprint = input.key('shift') ? 1.6 : 1; self.move(dir.x, dir.z, p.speed * sprint * boost(g, self, 'speed') * (swim ? 0.6 : 1));
        if (dir.lengthSq() > 0.01 && p.camera !== 'first-person') { const a = Math.atan2(dir.x, dir.z); let d = a - self.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); self.rotation.y += d * Math.min(1, dt * 12); }
        if (swim) { if (input.key('space')) self.velocity.y = Math.min(self.velocity.y + 20 * dt, 3.4); }
        else if (input.pressed('space') && self.jump(p.jump * boost(g, self, 'jump'))) g.audio.sfx('jump');
      },
    };
    case 'topdown': return {
      _label: 'Top-down behavior',
      start() { self.tags.add('player'); cam().topDown(self, { height: p.height }); },
      update(dt) { const dir = new THREE.Vector3(input.axis('horizontal'), 0, -input.axis('vertical')); if (dir.lengthSq() > 1) dir.normalize(); self.move(dir.x, dir.z, p.speed * boost(g, self, 'speed')); if (dir.lengthSq() > 0.01) { const a = Math.atan2(dir.x, dir.z); let d = a - self.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); self.rotation.y += d * Math.min(1, dt * 12); } },
    };
    case 'player2d': {
      // Side view: runs, and jumps the way players expect (a jump pressed just before landing or just after running off an edge still counts,
      // letting go early makes a short hop, falling is a little quicker than rising). Top view: walks in every direction.
      // Its own gravity is stronger than the world's (2.4 times, and more on the way down), so jumps are quick and snappy, not floaty.
      const RISE = 2.4, FALL = 3.6;
      let coyote = 0, buffer = 0, jumps = 0, cut = true;
      const jumpPressed = () => input.pressed('jump') || input.pressed('w') || input.pressed('up');
      const jumpHeld = () => input.key('jump') || input.key('w') || input.key('up');
      return {
        _label: 'Player (2D)',
        start() { self.tags.add('player'); if (p.camera !== 'fixed') cam().follow(self); },
        update(dt) {
          const ax = input.axis('horizontal'), ay = input.axis('vertical'), run = input.key('run') ? 1.5 : 1;
          const speed = p.speed * boost(g, self, 'speed') * run; const b = self.body;
          if (Math.abs(ax) > 0.15) self.flipX = ax < 0; // faces where it goes
          if (!g.is2D || g.view2D === 'top') { const d = new THREE.Vector2(ax, g.is2D ? ay : 0); if (d.lengthSq() > 1) d.normalize(); self.move(d.x, g.is2D ? d.y : 0, speed); return; }
          if (b?.type === 'dynamic') { const ground = b.onGround; const acc = (ground ? 70 : 38) * dt * Math.max(1, speed / 6); const want = ax * speed + (ground ? b.groundVelocity?.x || 0 : 0); b.velocity.x += Math.max(-acc, Math.min(acc, want - b.velocity.x)); }
          else self.move(ax, 0, speed);
          const grounded = self.onGround;
          if (grounded && (!b || b.velocity.y <= 0.05)) { coyote = 0.1; jumps = 0; } else coyote -= dt;
          buffer = jumpPressed() ? 0.13 : buffer - dt;
          const canJump = coyote > 0 || (p.doubleJump && jumps < 2);
          if (buffer > 0 && canJump && b) {
            const gy = Math.abs(g.physics.gravity.y) || 9.81, h = Math.max(0.2, +p.jump || 3.2) * boost(g, self, 'jump');
            b.velocity.y = Math.sqrt(2 * gy * RISE * h); jumps = coyote > 0 ? 1 : Math.max(2, jumps + 1); coyote = 0; buffer = 0; cut = false; g.audio.sfx('jump');
          }
          if (b && !cut && !jumpHeld() && b.velocity.y > 0) { b.velocity.y *= 0.45; cut = true; } // let go early: a short hop
          if (b?.type === 'dynamic') { b.gravityScale = b.velocity.y < 0 ? FALL : RISE; if (b.velocity.y < -24) b.velocity.y = -24; }
        },
      };
    }
    case 'collectible': return { _label: 'Collectible', onTrigger(other) { if (!isPlayer(other) || self._got) return; self._got = true; game().score = game().score + (+p.points || 1); if (p.sound) g.audio.play(p.sound); self.destroy(); if (!g.entities.some((e) => e.alive && (e.rec.behaviors || []).some((x) => x.type === 'collectible'))) g.gameApi().emit('allCollected'); } };
    case 'goal': { let done = false; const reach = (other) => { if (done || !isPlayer(other)) return; done = true; const api = game(); if (String(p.scene || '').trim()) { if (!api.goTo(String(p.scene).trim())) api.win(p.message); } else if (api.hasNextLevel) api.nextLevel(); else api.win(p.message); }; return { _label: 'Goal', onTrigger: reach, onCollision: reach }; } // the next level, or the win on the last one
    case 'hazard': return {
      _label: 'Hazard',
      onCollision(other) { if (isPlayer(other)) hurtPlayer(g, other, +p.damage || 1, self, p.message); }, onTrigger(other) { this.onCollision(other); },
      update() { const pl = g.sceneApi().player; if (pl && pl._hp != null && !pl.invincible && self.body && pl.body && g.physics.touching(self.body, pl.body)) hurtPlayer(g, pl, +p.damage || 1, self, p.message); }, // still in it: hurts again
    };
    case 'chase': { let on = false; return { _label: 'Chase', update(dt) { const pl = g.sceneApi().player; if (!pl || pl === self) return; const smart = p.smart !== false, d = self.distanceTo(pl); on = d < p.range * (on && smart ? 1.5 : 1); if (on && d > 0.6) self._seek(pl, p.speed, dt, smart); else self.move(0, 0, 0); } }; } // once it has seen the player, a way around may lead it a little farther off first
    case 'patrol': { let t = 0, stopped = false; const start = self.position.clone(); return { _label: 'Patrol', onActivate(on) { stopped = !(on ?? stopped); }, update(dt) { if (stopped) return; t += dt; const off = Math.sin((t * p.speed / Math.max(0.1, p.distance)) * Math.PI) * p.distance; const pos = start.clone(); pos[p.axis || 'x'] += off; if (g.is2D && (p.axis || 'x') === 'x' && Math.abs(pos.x - self.position.x) > 1e-4) self.flipX = pos.x < self.position.x; self.position.copy(pos); } }; }
    case 'spin': return { _label: 'Spin', update(dt) { self.rotation[p.axis || 'y'] += p.speed * DEG * dt; } };
    case 'bob': { let t = 0; return { _label: 'Float', update(dt) { const a = Math.sin(t * p.speed * Math.PI * 2); t += dt; self.position.y += (Math.sin(t * p.speed * Math.PI * 2) - a) * p.height; } }; }
    case 'bounce': return { _label: 'Bounce pad', onCollision(other, info) { if (other.body?.type === 'dynamic' && info.normal.y < -0.5) { other.body.velocity.y = p.force; g.audio.sfx('jump'); } }, onTrigger(other) { if (other.body?.type === 'dynamic') { other.body.velocity.y = p.force; g.audio.sfx('jump'); } } };
    case 'spawner': { let t = 0; const made = []; return { _label: 'Spawner', update(dt) { t += dt; if (t < p.every) return; t = 0; for (let i = made.length - 1; i >= 0; i--) if (!made[i].alive) made.splice(i, 1); if (made.length >= p.max) return; const pos = self.position.clone().add(new THREE.Vector3(rand(-p.spread, p.spread), 0, rand(-p.spread, p.spread))); const e = p.object ? g.spawn(p.object, { position: pos }) : g.spawn('sphere', { position: pos, color: '#' + new THREE.Color().setHSL(Math.random(), 0.7, 0.55).getHexString() }); if (e) made.push(e); } }; }
    case 'shooter': return { _label: 'Shooter', update() { if (!input.pressed('mouse0') && !input.pressed('f')) return; const dir = new THREE.Vector3(); g.camera.getWorldDirection(dir); const from = self.position.clone().add(new THREE.Vector3(0, 0.5, 0)).addScaledVector(dir, 0.8); const s = g.spawn('sphere', { position: from, color: p.color, params: { radius: p.size, detail: 12 }, physics: 'dynamic', name: 'Bullet', tags: ['bullet'] }); if (!s) return; s.data.owner = self; s._damage = +p.damage || 1; s.body.gravityScale = 0.15; s.body.velocity.copy(dir.multiplyScalar(p.speed)); s.after(3, () => s.destroy()); g.audio.sfx('laser'); } };
    case 'lifetime': return { _label: 'Lifetime', start() { self.after(p.seconds, () => self.destroy()); } };
    case 'clickable': return { _label: 'Clickable', onClick() { g.ui.message(p.message, 2); g.audio.sfx('click'); } };
    case 'music': return { _label: 'Music', start() { if (p.sound) g.audio.play(p.sound, { volume: p.volume, loop: p.loop }); } };
    case 'animator': {
      // Stands, walks, runs, jumps and falls from how it moves (whatever moves it: a behavior, physics or a script).
      const last = new THREE.Vector3(); let started = false, air = 0, cur = null, names = null; const picked = {};
      const pick = (state) => {
        if (state in picked) return picked[state];
        const want = p[state]; return (picked[state] = want && names.includes(want) ? want : guessClip(names, state) || '');
      };
      return {
        _label: 'Animate as it moves',
        update(dt) {
          if (dt <= 0) return; const pos = self.position;
          if (!started) { last.copy(pos); started = true; return; }
          const vx = (pos.x - last.x) / dt, vy = (pos.y - last.y) / dt, vz = (pos.z - last.z) / dt; last.copy(pos);
          if (!self.object.userData.modelLoaded) return;
          names ||= self.animations; if (!names.length) return;
          if (self._hold) { cur = null; return; } // a script's animation plays until it ends or stopAnimation()
          const top2d = g.is2D && g.view2D === 'top'; const hs = top2d ? Math.hypot(vx, vy) : Math.hypot(vx, vz); air = top2d || self.onGround ? 0 : air + dt;
          if (g.is2D && p.face !== false && Math.abs(vx) > 0.3) self.flipX = vx < 0; // 2D: faces the way it goes
          let state = air > 0.12 ? (vy > 0.3 ? 'jump' : 'fall') : hs > p.runSpeed ? 'run' : hs > 0.25 ? 'walk' : 'idle'; // short hops over bumps don't count
          let name = pick(state);
          if (!name && state === 'fall') name = pick('jump'); // the jump clip, held at its end, falls too
          if (!name && state === 'run') { name = pick('walk'); state = 'walk'; }
          if (!name && state === 'walk') name = pick('run');
          if (!name) name = pick('idle') || names[0];
          const once = state === 'jump' || (state === 'fall' && name === pick('jump'));
          if (name !== cur) { self.playAnimation(name, { loop: !once, fade: p.fade, _auto: true }); cur = name; }
          const ref = state === 'walk' ? p.walkSpeed : state === 'run' ? p.runSpeed * 1.3 : 0;
          if ((self._action || self._flip) && ref > 0) self.animationSpeed = p.matchSpeed ? Math.min(2, Math.max(0.5, hs / ref)) : 1;
        },
      };
    }
    case 'car': {
      let v = null; const wheels = []; const pos = new THREE.Vector3(), q = new THREE.Quaternion(); let own = [];
      return {
        _label: 'Car',
        start() {
          self.tags.add('player'); v = g.physics.addVehicle(self.body, { topSpeed: p.speed, accel: p.acceleration, steer: p.steering });
          if (!v) { g.reportError(new Error(`${self.name}: a car needs physics that falls ("Falls and can be pushed")`), 'Car'); return; }
          self.object.traverse((m) => { if (m !== self.object && /wheel|tire|tyre/i.test(m.name)) own.push(m); });
          if (!own.length) for (const w of v.wheels) { // simple wheels when the car has none of its own
            const geo = new THREE.CylinderGeometry(w.radius, w.radius, w.radius * 0.7, 20).rotateZ(Math.PI / 2);
            const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#1d1f24', roughness: 0.8 })); mesh.castShadow = true; mesh.userData.helper = true;
            const hub = new THREE.Mesh(new THREE.CylinderGeometry(w.radius * 0.45, w.radius * 0.45, w.radius * 0.72, 12).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#c9ccd2', metalness: 0.6, roughness: 0.35 })); hub.userData.helper = true; mesh.add(hub);
            g.scene.add(mesh); wheels.push(mesh);
          }
          if (p.camera !== 'fixed') cam().chase(self);
        },
        update(dt) {
          if (!v) return;
          const pad = input.pad; const trig = pad.connected ? pad.trigger('rt') - pad.trigger('lt') : 0; // triggers: right drives, left brakes and reverses
          v.control(Math.max(-1, Math.min(1, input.axis('vertical') + trig)), -input.axis('horizontal'), input.key('space') ? 1 : 0);
          if (input.pressed('r')) { const yaw = new THREE.Euler().setFromQuaternion(self.object.quaternion, 'YXZ').y; self.object.quaternion.setFromEuler(new THREE.Euler(0, yaw, 0)); self.position.y += 1.2; self.velocity.set(0, 0, 0); self.angularVelocity.set(0, 0, 0); }
          wheels.forEach((m, i) => { v.wheelLocal(i, pos, q); m.position.copy(pos.applyQuaternion(self.object.quaternion).add(self.position)); m.quaternion.copy(self.object.quaternion).multiply(q); });
          own.forEach((m, i) => { const w = v.wheels[Math.min(i, v.wheels.length - 1)]; m.rotation.x = w.spin; });
          g.ui.text('__speed', Math.round(Math.abs(v.speed) * 3.6) + ' km/h', { right: 16, bottom: 14 });
        },
        onDestroy() { wheels.forEach((m) => m.removeFromParent()); },
      };
    }
  }
  return makeGameBehavior(g, self, b, p);
}

/* ============================== Boot (inside the game page) ============================== */
export async function boot() {
  const root = document.getElementById('game') || document.body;
  let data = window.__GAME__;
  if (!data) {
    const [scene, assets] = await Promise.all([fetch('./scene.json').then((r) => r.json()), fetch('./assets.json').then((r) => r.json()).catch(() => ({}))]);
    data = { scene, assets, bridge: new URLSearchParams(location.search).has('bridge') };
  }
  let host = null;
  if (data.bridge && window.parent !== window) {
    host = { send: (m) => window.parent.postMessage({ __enterprise: true, ...m }, '*') };
    addEventListener('message', (e) => { if (e.source !== window.parent || !e.data?.__enterprise) return; const m = e.data; if (m.type === 'net') game.net._receive(m); else if (m.type === 'pause') game.paused = true; else if (m.type === 'resume') game.paused = false; else if (m.type === 'step') { game.paused = true; game._step = true; } else if (m.type === 'restart') game.restart(); else if (m.type === 'debug') game.setDebug(!!m.physics); else if (m.type === 'quality') game.setQuality(m.value); else if (m.type === 'input') game.input._setSlot(m.player, m.players); });
    // The editor's play keys (F5 to F8, Pause, Ctrl+P, Alt+P, Ctrl+Enter) still work while the game has the keyboard
    addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (/^(F5|F6|F7|F8|Pause)$/.test(e.key) || (mod && (e.code === 'KeyP' || e.key === 'Enter')) || (e.altKey && !mod && e.code === 'KeyP')) { e.preventDefault(); e.stopPropagation(); host.send({ type: 'key', key: e.key, code: e.code, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, alt: e.altKey }); }
    }, true);
    addEventListener('error', (e) => host.send({ type: 'log', level: 'error', text: e.message }));
    addEventListener('unhandledrejection', (e) => host.send({ type: 'log', level: 'error', text: String(e.reason?.message || e.reason) }));
  }
  const game = new Game(root, data, { host }); window.game = game;
  try { await game.start(); } catch (e) { game.reportError(e, 'Could not start the game'); }
  if (window.parent === window) root.querySelector('canvas')?.focus(); // inside Enterprise the Play window focuses the frame itself
}
