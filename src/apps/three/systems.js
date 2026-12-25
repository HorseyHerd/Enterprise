// Enterprise Engine game systems: health and damage, checkpoints, keys and doors, switches and buttons, teleporters,
// platforms that fall, things that break or explode, enemies, power-ups, lives and a time limit. Each one is a
// ready-made behavior (no code), and scripts use the same pieces: self.damage(1), self.heal(), game.give('gold'),
// scene.find('Gate').activate(), self.teleport(target).
import * as THREE from 'three';

/** Ready-made behaviors added by the game systems (merged into BEHAVIORS). labels: friendlier field names. */
export const GAME_BEHAVIORS = {
  health: {
    label: 'Health (can be hurt)', icon: 'heart', params: { health: 3, whenOut: 'auto' },
    options: { whenOut: [{ value: 'auto', label: 'Automatic' }, { value: 'respawn', label: 'Start again (checkpoint)' }, { value: 'over', label: 'Game over' }, { value: 'destroy', label: 'Disappear' }] },
    labels: { health: 'Health', whenOut: 'When it runs out' },
  },
  checkpoint: { label: 'Checkpoint (start again here)', icon: 'flag', params: { message: 'Checkpoint!' } },
  key: { label: 'Key (opens a door)', icon: 'key-round', params: { name: 'gold', sound: 'powerup' }, labels: { name: 'Key name' } },
  door: {
    label: 'Door (opens with a key or switch)', icon: 'lock', params: { key: 'gold', opens: 'up', message: '', keepKey: false },
    options: { opens: [{ value: 'up', label: 'Slides up' }, { value: 'down', label: 'Sinks down' }, { value: 'left', label: 'Slides left' }, { value: 'right', label: 'Slides right' }, { value: 'fade', label: 'Fades away' }] },
    labels: { key: 'Needs the key (empty: only a switch)', opens: 'Opens', message: 'Says when locked (empty: automatic)', keepKey: 'Keep the key after' },
  },
  switch: {
    label: 'Switch or button', icon: 'toggle-left', params: { target: '', press: 'step', action: 'toggle', once: false },
    options: {
      press: [{ value: 'step', label: 'Stepping on it' }, { value: 'touch', label: 'Touching it' }, { value: 'click', label: 'Clicking it' }],
      action: [{ value: 'toggle', label: 'Switch on / off' }, { value: 'on', label: 'Turn on (open)' }, { value: 'off', label: 'Turn off (close)' }, { value: 'hold', label: 'On while pressed' }],
    },
    labels: { target: 'Controls', press: 'Pressed by', action: 'Does', once: 'Only once' },
  },
  teleporter: { label: 'Teleporter', icon: 'orbit', params: { target: '' }, labels: { target: 'Sends to' } },
  crumble: { label: 'Falls when stepped on', icon: 'arrow-down-to-line', params: { delay: 0.6, comesBack: 4 }, labels: { delay: 'Shakes for (s)', comesBack: 'Comes back after (s, 0 = never)' } },
  breakable: { label: 'Breaks when hit', icon: 'hammer', params: { strength: 6, pieces: 10, points: 0 }, labels: { strength: 'Hit speed to break (m/s)', pieces: 'Pieces', points: 'Points' } },
  explosive: { label: 'Explodes when hit', icon: 'flame', params: { radius: 5, force: 14, damage: 2, strength: 5 }, labels: { radius: 'Blast size (m)', force: 'Blast force', damage: 'Damage', strength: 'Hit speed to set off (m/s)' } },
  enemy: {
    label: 'Enemy (hurts the player)', icon: 'swords', params: { speed: 2.5, range: 12, damage: 1, health: 1, points: 5, stomp: true, smart: true },
    labels: { range: 'Sees the player within (m)', health: 'Health', points: 'Points when defeated', stomp: 'Defeated by jumping on it', smart: 'Finds a way around walls' },
  },
  powerup: {
    label: 'Power-up', icon: 'zap', params: { kind: 'heal', amount: 1, seconds: 8 },
    options: { kind: [{ value: 'heal', label: 'Health back' }, { value: 'life', label: 'Extra life' }, { value: 'speed', label: 'Run faster' }, { value: 'jump', label: 'Jump higher' }, { value: 'shield', label: 'Can’t be hurt' }, { value: 'points', label: 'Points' }] },
    labels: { kind: 'Gives', seconds: 'Lasts (s)' },
  },
};

/** How the Add behavior menu groups every behavior. */
export const BEHAVIOR_GROUPS = [
  { label: 'Players', types: ['player', 'topdown', 'player2d', 'car', 'health', 'shooter'] },
  { label: 'Goals & pickups', types: ['collectible', 'goal', 'checkpoint', 'key', 'powerup'] },
  { label: 'Enemies & dangers', types: ['enemy', 'hazard', 'chase'] },
  { label: 'Doors, switches & teleporters', types: ['door', 'switch', 'teleporter'] },
  { label: 'Moving things', types: ['patrol', 'spin', 'bob', 'crumble', 'bounce'] },
  { label: 'Animation', types: ['animator'] },
  { label: 'Break and blow up', types: ['breakable', 'explosive'] },
  { label: 'Other', types: ['spawner', 'lifetime', 'clickable', 'music'] },
];

export const isPlayer = (o) => !!o && (o.has('player') || (o.rec.behaviors || []).some((x) => x.type === 'player' || x.type === 'topdown' || x.type === 'player2d' || x.type === 'car'));
const now = (g) => g.time.elapsed;
const _box = new THREE.Box3(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const rand = (a, b) => a + Math.random() * (b - a);
const findAll = (g, names) => String(names || '').split(',').map((n) => n.trim()).filter(Boolean).map((n) => g.sceneApi().find(n)).filter(Boolean);

/* ---------------- State ---------------- */
/** Fresh game-system state for a new run (checkpoint, items, timer). */
export function resetSystems(g) {
  g.sys = { checkpoint: null, items: new Map(), timeLeft: null, watch: new Set(), lastTimer: '' };
}
/** Scene settings that start the game: lives, a time limit, winning when everything is collected. */
export function applyGameSettings(g, settings = {}) {
  if (g._carry) settings = { ...settings, lives: 0 }; // a new level: the lives carry on from the last one
  if (settings.saveBest) { g.sys.best = Math.max(0, +g.saveData?.best || 0); g.gameApi().score = g._score; } // shows “Score · Best” and remembers the best between plays
  const api = g.gameApi();
  if (settings.lives > 0) api.lives = Math.round(settings.lives);
  if (settings.timeLimit > 0) { g.sys.timeLeft = settings.timeLimit; drawTimer(g); }
  if (settings.winWhenCollected) api.on('allCollected', () => (api.hasNextLevel ? api.nextLevel() : api.win(settings.winMessage || 'You got them all!'))); // with levels: the next one
}

/* ---------------- Health and damage ---------------- */
export function setHealth(g, e, hp, max) {
  if (max != null) e._maxHp = Math.max(1, max);
  e._hp = Math.max(0, Math.min(e._maxHp ?? hp, hp));
  if (isPlayer(e) || e === g.sceneApi().player) drawHealth(g, e);
}
/**
 * Hurts an entity. Behaviors and scripts hear it (onDamage), things with health lose some, and at zero they are out
 * (onDeath). Returns true when something reacted.
 */
export function damage(g, e, amount = 1, from = null) {
  if (!e?.alive || g.ended || !(amount > 0)) return false;
  if ((e._invUntil || 0) > now(g)) return false;
  const listens = e.scripts.some((s) => s.onDamage || s.onDeath);
  g.call(e, 'onDamage', amount, from);
  if (e._hp == null) return listens;
  e._hp = Math.max(0, e._hp - amount);
  flash(g, e);
  const player = isPlayer(e);
  if (player) { drawHealth(g, e); g.cameraApi().shake(0.3, 0.25); g.audio.sfx('hit'); g.input.rumble?.(0.55, 0.22); if (e._hp > 0) invincible(g, e, 1.2); }
  else g.audio.sfx('hit', { at: e });
  if (from?.position && e.body?.type === 'dynamic') { // a little knock back, away from what hit it
    _v.subVectors(e.position, from.position); _v.y = 0; if (_v.lengthSq() < 1e-6) _v.set(0, 0, 1); _v.normalize();
    e.body.velocity.x += _v.x * 4; e.body.velocity.z += _v.z * 4; e.body.velocity.y = Math.max(e.body.velocity.y, 3);
  }
  if (e._hp <= 0) knockOut(g, e, from);
  return true;
}
export function heal(g, e, amount = 1) {
  if (!e?.alive || e._hp == null) return false;
  setHealth(g, e, Math.min(e._maxHp, e._hp + amount)); return true;
}
/** Health ran out: players start again (or the game ends); everything else is defeated. */
export function knockOut(g, e, from) {
  g.call(e, 'onDeath', from);
  if (!e.alive || g.ended) return;
  const mode = e._whenOut || 'auto';
  if (mode === 'over') return g.gameApi().over(isPlayer(e) ? 'Out of health!' : `${e.name} is out!`);
  if (mode === 'respawn' || (mode === 'auto' && isPlayer(e))) return playerDown(g, e, 'Out of health!', { force: true });
  defeat(g, e, from);
}
/** An enemy (or anything with health) is defeated: a puff, points, and it is gone. */
export function defeat(g, e, from) {
  if (!e.alive) return;
  const at = e.position.clone(); at.y += 0.3;
  g.burst('puff', at, { size: 0.8 }); g.burst('stars', at, { count: 14 });
  if (e._points) g.gameApi().score = (g.gameApi().score || 0) + e._points;
  g.gameApi().emit('defeated', e);
  e.destroy();
}
/** The player was caught (a hazard, a fall, out of health): lose a life and start again, or the game is over. */
export function playerDown(g, e, msg = 'Ouch! Try again.', { force = false } = {}) {
  if (g.ended || !e?.alive) return;
  if (!force && (e._invUntil || 0) > now(g)) return;
  const api = g.gameApi();
  g.cameraApi().shake(0.4, 0.3); g.input.rumble?.(0.85, 0.4);
  if (api.lives != null) {
    g.audio.sfx('hit');
    api.lives = api.lives - 1; // at zero the game is over
    if (!g.ended) respawn(g, e);
    return;
  }
  if (g.sys.checkpoint) { g.audio.sfx('hit'); respawn(g, e); g.ui.message('Back to the checkpoint', 1.4); return; }
  api.over(msg);
}
/** Back to the last checkpoint (or where it started), healthy and briefly safe. */
export function respawn(g, e) {
  const cp = g.sys.checkpoint; const to = cp?.position || e._home;
  if (!to) return;
  e.position.copy(to);
  if (!cp && e._homeQ) e.object.quaternion.copy(e._homeQ);
  if (e.body) { e.body.velocity.set(0, 0, 0); e.body.angularVelocity.set(0, 0, 0); }
  if (e._maxHp) setHealth(g, e, e._maxHp);
  invincible(g, e, 1.5);
  g.call(e, 'onRespawn');
}
/** Can't be hurt for a while (blinks). */
export function invincible(g, e, seconds) {
  e._invUntil = Math.max(e._invUntil || 0, now(g) + seconds); g.sys.watch.add(e);
}
/** A quick red glow when hurt. */
function flash(g, e, color = '#ff3030') {
  e.object.traverse((m) => {
    if (!m.isMesh || !m.material?.emissive || Array.isArray(m.material)) return;
    if (!m.userData.ownMat) { m.material = m.material.clone(); m.userData.ownMat = true; }
    if (!m.userData._em) m.userData._em = [m.material.emissive.getHex(), m.material.emissiveIntensity];
    m.material.emissive.set(color); m.material.emissiveIntensity = 0.9;
  });
  e._flashUntil = now(g) + 0.14; g.sys.watch.add(e);
}
function unflash(e) {
  e.object.traverse((m) => { const em = m.userData._em; if (m.isMesh && em && m.material?.emissive) { m.material.emissive.setHex(em[0]); m.material.emissiveIntensity = em[1]; delete m.userData._em; } });
  e._flashUntil = 0;
}
/** Hurts the player: health goes down, or (without health) the player is caught. */
export function hurtPlayer(g, pl, amount, from, msg) {
  if (pl._hp != null) return damage(g, pl, amount, from);
  playerDown(g, pl, msg); return true;
}

/* ---------------- Items (keys and more) ---------------- */
const itemKey = (name) => String(name || 'key').trim().toLowerCase();
export function give(g, name, n = 1) { const k = itemKey(name); g.sys.items.set(k, (g.sys.items.get(k) || 0) + n); drawItems(g); g.gameApi().emit('item', { name: k, count: g.sys.items.get(k) }); }
export function has(g, name) { return (g.sys.items.get(itemKey(name)) || 0) > 0; }
export function take(g, name, n = 1) { const k = itemKey(name); const c = g.sys.items.get(k) || 0; if (c < n) return false; if (c - n > 0) g.sys.items.set(k, c - n); else g.sys.items.delete(k); drawItems(g); return true; }

/* ---------------- Checkpoints, switches, teleporters ---------------- */
export function reachCheckpoint(g, cp, pl, message) {
  if (g.sys.checkpoint?.entity === cp) return;
  const old = g.sys.checkpoint?.entity; if (old?.alive) old.setEmissive('#000000', 0);
  const at = pl.position.clone(); at.y += 0.3;
  g.sys.checkpoint = { entity: cp, position: at };
  cp.setEmissive('#3ddc84', 0.6);
  g.audio.sfx('powerup'); g.burst('stars', cp.position, { count: 16 });
  if (message) g.ui.message(message, 1.4);
  g.gameApi().emit('checkpoint', cp);
}
/**
 * Turns something on or off (true / false; nothing = the other way). Doors open and close, moving things start and
 * stop, lights and effects switch, and anything else appears or disappears. Scripts can answer with onActivate(on).
 */
export function activate(g, e, on, by = null) {
  if (!e?.alive) return;
  if (e.scripts.some((s) => typeof s.onActivate === 'function')) { g.call(e, 'onActivate', on, by); return; }
  const o = e.object;
  if (o.isEmitter) { const run = on ?? !o.running; if (run) o.start(); else o.stop(); return; }
  if (e.rec.type === 'light') { o.visible = on ?? !o.visible; return; }
  const show = on ?? !o.visible; o.visible = show;
  if (show && !e.body) g.addBody(e, { ...e.rec, visible: true }); // it was hidden from the start: make it solid now
  if (e.body) e.body.enabled = show;
}
/** Moves something to another object (on top of it), keeping it safe from teleporting straight back. */
export function teleport(g, e, to) {
  const target = to?.object ? to : null; const at = new THREE.Vector3();
  if (target) { _box.setFromObject(target.object); if (_box.isEmpty()) at.copy(target.position); else at.set((_box.min.x + _box.max.x) / 2, _box.max.y, (_box.min.z + _box.max.z) / 2); }
  else if (to?.isVector3) at.copy(to); else if (Array.isArray(to)) at.fromArray(to); else return false;
  const half = e.body?.size ? e.body.size.y / 2 : 0.5;
  g.burst('magic', e.position, { count: 40 });
  e.position.set(at.x, at.y + half + 0.05, at.z);
  if (e.body) { e.body.velocity.set(0, 0, 0); e.body.angularVelocity.set(0, 0, 0); }
  e._tpUntil = now(g) + 1;
  g.burst('magic', e.position, { count: 40 }); g.audio.sfx('powerup');
  return true;
}

/* ---------------- Breaking and exploding ---------------- */
/** Breaks an object into pieces that fly apart and fade away. */
export function breakApart(g, e, from, { pieces = 10, points = 0 } = {}) {
  if (!e.alive || e._broken) return; e._broken = true;
  _box.setFromObject(e.object); if (_box.isEmpty()) _box.setFromCenterAndSize(e.position, _v.set(1, 1, 1));
  const size = _box.getSize(new THREE.Vector3()), center = _box.getCenter(new THREE.Vector3());
  const n = Math.max(2, Math.min(24, Math.round(pieces))); const k = Math.cbrt(n); const color = e.rec.material?.color || '#a8743f';
  const piece = { width: Math.max(0.08, size.x / k), height: Math.max(0.08, size.y / k), depth: Math.max(0.08, size.z / k) };
  const hitAt = from?.position || center; const base = e.body?.velocity?.clone() || new THREE.Vector3();
  e.destroy();
  for (let i = 0; i < n; i++) {
    const pos = new THREE.Vector3(rand(_box.min.x + piece.width / 2, _box.max.x - piece.width / 2), rand(_box.min.y + piece.height / 2, _box.max.y - piece.height / 2), rand(_box.min.z + piece.depth / 2, _box.max.z - piece.depth / 2));
    const s = g.spawn('box', { position: pos, color, params: piece, physics: 'dynamic', name: (e.name || 'Piece') + ' piece', tags: ['debris'], scripts: false }); if (!s) continue;
    _v2.subVectors(pos, hitAt); _v2.y = Math.abs(_v2.y) + 0.5; _v2.normalize();
    s.body.velocity.copy(base).addScaledVector(_v2, rand(2.5, 5.5)); s.body.angularVelocity.set(rand(-6, 6), rand(-6, 6), rand(-6, 6));
    s.after(rand(2.2, 3.4), () => s.destroy());
  }
  g.burst('puff', center, { size: Math.max(0.6, Math.max(size.x, size.y, size.z) * 0.8) }); g.audio.sfx('hit', { at: center });
  if (points) g.gameApi().score = (g.gameApi().score || 0) + points;
  g.gameApi().emit('broken', e);
}
/**
 * A blast: pushes and spins what can move, shakes the camera, shows fire and smoke, and hurts what is near (closer
 * hurts more). Explosives caught in it go off too.
 */
export function explosion(g, at, o = {}) {
  const radius = o.radius ?? 5, force = o.force ?? 12;
  const hit = g.physics.explode(at, radius, force);
  if (o.shake !== false) g.cameraApi().shake(0.35, 0.35);
  { const pl = g.sceneApi().player; const d = pl?.alive ? pl.position.distanceTo(at) : Infinity; if (d < radius * 4) g.input.rumble?.(Math.min(1, 0.35 + 0.65 * (1 - d / (radius * 4))), 0.45); } // felt in the hands, more when close
  if (o.effect !== false) { const k = Math.max(0.4, radius / 5); g.burst('explosion', at, { size: 1.1 * k, speed: 7 * k }); g.burst('puff', at, { size: 1.3 * k }); g.burst('sparks', at, { count: 30 }); }
  if (o.sound) g.audio.sfx('explosion', { at, volume: 1.3 });
  const dmg = o.damage ?? 1;
  if (dmg > 0) {
    const seen = new Set();
    for (const b of g.physics.overlapSphere(at, radius)) {
      const e = b.obj.userData.entity; if (!e || seen.has(e) || e === o.source || !e.alive) continue; seen.add(e);
      const d = e.position.distanceTo(at); damage(g, e, Math.max(1, Math.round(dmg * (1 - d / radius) + 0.4)), o.source || null);
    }
  }
  return hit.map((b) => b.obj.userData.entity).filter(Boolean);
}

/* ---------------- Power-ups ---------------- */
export function boost(g, e, kind) { const b = e._boosts?.[kind]; return b && b.until > now(g) ? b.k : 1; }
export function applyPowerup(g, pl, p) {
  const api = g.gameApi(); const s = Math.max(1, +p.seconds || 8);
  switch (p.kind) {
    case 'life': api.lives = (api.lives ?? 1) + (+p.amount || 1); g.ui.message('Extra life!', 1.4); break;
    case 'speed': (pl._boosts ||= {}).speed = { k: 1.6, until: now(g) + s }; g.ui.message('Faster!', 1.4); break;
    case 'jump': (pl._boosts ||= {}).jump = { k: 1.45, until: now(g) + s }; g.ui.message('Super jump!', 1.4); break;
    case 'shield': invincible(g, pl, s); pl._shield = now(g) + s; g.ui.message('Can’t be hurt!', 1.4); break;
    case 'points': api.score = (api.score || 0) + (+p.amount || 1); break;
    default: if (!heal(g, pl, +p.amount || 1)) api.score = (api.score || 0) + 1; break; // nothing to heal: a point instead
  }
  g.gameApi().emit('powerup', { kind: p.kind || 'heal', player: pl });
}

/* ---------------- Every frame ---------------- */
export function updateSystems(g, dt) {
  const t = now(g);
  if (g.sys.timeLeft != null && dt > 0 && !g.ended) {
    g.sys.timeLeft = Math.max(0, g.sys.timeLeft - dt); drawTimer(g);
    if (g.sys.timeLeft <= 0) { g.sys.timeLeft = null; g.gameApi().over('Time’s up!'); }
  }
  for (const e of g.sys.watch) {
    if (!e.alive) { g.sys.watch.delete(e); continue; }
    if (e._flashUntil && t >= e._flashUntil) unflash(e);
    const inv = (e._invUntil || 0) > t;
    if (inv && !e._shield) { e.object.visible = Math.floor(t * 12) % 2 === 0; e._blink = true; }
    else if (e._blink) { e.object.visible = true; e._blink = false; }
    if (!inv && !e._flashUntil) g.sys.watch.delete(e);
    if (e._shield && e._shield <= t) e._shield = 0;
  }
}

/* ---------------- On screen ---------------- */
function drawHealth(g, e) {
  const max = e._maxHp || 1, hp = Math.ceil(e._hp ?? max);
  if (max <= 10) { g.ui.remove('__healthbar'); g.ui.text('__health', '♥'.repeat(hp) + '♡'.repeat(Math.max(0, max - hp)), { x: 16, y: 46, color: '#ff5d73', size: 24 }); }
  else { g.ui.remove('__health'); g.ui.bar('__healthbar', hp / max, { x: 16, y: 56, width: 180, color: '#ff5d73' }); }
}
function drawItems(g) {
  const list = [...g.sys.items].map(([k, c]) => (c > 1 ? `${k} ×${c}` : k));
  if (!list.length) return g.ui.remove('__items');
  g.ui.text('__items', 'Keys: ' + list.join(', '), { x: 16, y: 80, size: 18, color: '#ffe08a' });
}
function drawTimer(g) {
  const s = Math.ceil(g.sys.timeLeft ?? 0); const txt = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  if (txt === g.sys.lastTimer) return; g.sys.lastTimer = txt;
  g.ui.text('__timer', txt, { center: true, y: 14, size: 26, color: s <= 10 ? '#ff6b6b' : '#fff' });
}

/* ---------------- The behaviors ---------------- */
/** Makes one of the game-system behaviors for an entity, or null when the type is not one of them. */
export function makeGameBehavior(g, self, b, p) {
  const input = g.input, game = () => g.gameApi();
  switch (b.type) {
    case 'health': return { _label: 'Health', start() { self._whenOut = p.whenOut; setHealth(g, self, Math.max(1, +p.health || 3), Math.max(1, +p.health || 3)); } };
    case 'checkpoint': return { _label: 'Checkpoint', onTrigger(other) { if (isPlayer(other)) reachCheckpoint(g, self, other, p.message); }, onCollision(other) { this.onTrigger(other); } };
    case 'key': return {
      _label: 'Key',
      update(dt) { self.rotation.y += dt * 1.6; },
      onTrigger(other) {
        if (!isPlayer(other) || self._got) return; self._got = true;
        give(g, p.name); if (p.sound) g.audio.play(p.sound); g.burst('stars', self.position, { count: 18 });
        g.ui.message(`Got the ${String(p.name || '').trim() || 'key'} key`, 1.4); self.destroy();
      },
      onCollision(other) { this.onTrigger(other); },
    };
    case 'door': {
      let open = false, t = 0, closed = null, offset = null, lastMsg = -9, fadeMats = null;
      const setOpen = (v) => { if (v === open) return; open = v; g.audio.sfx(v ? 'powerup' : 'click', { at: self }); g.gameApi().emit(v ? 'doorOpened' : 'doorClosed', self); if (p.opens === 'fade' && self.body) self.body.enabled = !v; };
      return {
        _label: 'Door',
        start() {
          closed = self.position.clone(); _box.setFromObject(self.object); const size = _box.isEmpty() ? new THREE.Vector3(1, 2, 0.2) : _box.getSize(new THREE.Vector3());
          const side = new THREE.Vector3(1, 0, 0).applyQuaternion(self.object.quaternion); side.y = 0; if (side.lengthSq() < 1e-6) side.set(1, 0, 0); side.normalize();
          const w = Math.max(size.x, size.z) + 0.05;
          offset = p.opens === 'down' ? new THREE.Vector3(0, -(size.y + 0.05), 0) : p.opens === 'left' ? side.multiplyScalar(-w) : p.opens === 'right' ? side.multiplyScalar(w) : p.opens === 'fade' ? new THREE.Vector3() : new THREE.Vector3(0, size.y + 0.05, 0);
        },
        tryOpen(other) {
          if (open || !isPlayer(other)) return;
          const need = String(p.key || '').trim();
          if (need && has(g, need)) { if (!p.keepKey) take(g, need); setOpen(true); return; }
          if (now(g) - lastMsg > 2.5) { lastMsg = now(g); g.ui.message(p.message || (need ? `Locked. Find the ${need} key!` : 'Locked. Look for a switch.'), 1.6); g.audio.sfx('click'); }
        },
        onCollision(other) { this.tryOpen(other); }, onTrigger(other) { this.tryOpen(other); },
        onActivate(on) { setOpen(on ?? !open); },
        update(dt) {
          if (!closed) return;
          const goal = open ? 1 : 0; if (t === goal) return;
          t = goal > t ? Math.min(1, t + dt / 0.8) : Math.max(0, t - dt / 0.8);
          const k = t * t * (3 - 2 * t);
          if (p.opens === 'fade') {
            if (!fadeMats) { fadeMats = []; self.object.traverse((m) => { if (m.isMesh && m.material && !Array.isArray(m.material)) { if (!m.userData.ownMat) { m.material = m.material.clone(); m.userData.ownMat = true; } fadeMats.push([m.material, m.material.opacity, m.material.transparent]); } }); }
            for (const [mat, op] of fadeMats) { mat.transparent = true; mat.opacity = op * (1 - k); }
            self.object.visible = k < 0.999; if (k === 0) for (const [mat, op, tr] of fadeMats) { mat.opacity = op; mat.transparent = tr; }
          } else self.position.copy(closed).addScaledVector(offset, k);
        },
      };
    }
    case 'switch': {
      let on = false, down = false, used = false, cool = 0;
      const fire = (pressedNow) => {
        if (p.once && used && p.action !== 'hold') return;
        const targets = findAll(g, p.target);
        if (p.action === 'hold') { if (pressedNow === on) return; on = pressedNow; }
        else if (!pressedNow) return;
        else { if (cool > 0) return; cool = 0.35; on = p.action === 'on' ? true : p.action === 'off' ? false : !on; }
        used = true;
        for (const tg of targets) activate(g, tg, on, self);
        self.setEmissive(on ? '#3ddc84' : '#000000', on ? 0.55 : 0); g.audio.sfx('click', { at: self });
        g.gameApi().emit('switch', { name: self.name, on });
        if (p.target && !targets.length) g.reportError(new Error(`${self.name}: nothing called “${p.target}” to switch`), 'Switch');
      };
      return {
        _label: 'Switch',
        update(dt) {
          cool -= dt; if (p.press === 'click' || !self.body) return;
          const touching = g.physics.touchingBodies(self.body).some((o) => o.type === 'dynamic' && o.obj.userData.entity && (p.press === 'touch' || o.obj.position.y > self.position.y));
          if (touching !== down) { down = touching; fire(down); }
        },
        onClick() { if (p.press === 'click') { fire(true); if (p.action === 'hold') self.after(0.6, () => fire(false)); } },
      };
    }
    case 'teleporter': return {
      _label: 'Teleporter',
      update(dt) { self.rotation.y += dt * 0.8; },
      onTrigger(other) {
        if (!other.body || other.body.type !== 'dynamic' || (other._tpUntil || 0) > now(g) || other.has('debris')) return;
        const to = findAll(g, p.target)[0];
        if (!to) { if (!self._warned) { self._warned = true; g.reportError(new Error(`${self.name}: choose where it sends things (Sends to)`), 'Teleporter'); } return; }
        teleport(g, other, to);
      },
      onCollision(other) { this.onTrigger(other); },
    };
    case 'crumble': {
      let state = 'idle', t = 0, home = null, homeQ = null;
      const reset = () => { self.object.quaternion.copy(homeQ); self.position.copy(home); g.physics.setType(self.body, 'static'); self.visible = true; if (self.body) self.body.enabled = true; state = 'idle'; };
      return {
        _label: 'Falls when stepped on',
        start() { home = self.position.clone(); homeQ = self.object.quaternion.clone(); },
        update(dt) {
          if (!home || !self.body) return;
          if (state === 'idle') { if (g.physics.touchingBodies(self.body).some((o) => o.type === 'dynamic' && o.obj.position.y > self.position.y && !o.obj.userData.entity?.has('debris'))) { state = 'shake'; t = 0; } }
          else if (state === 'shake') {
            t += dt; self.position.set(home.x + rand(-0.035, 0.035), home.y, home.z + rand(-0.035, 0.035));
            if (t >= p.delay) { self.position.copy(home); g.physics.setType(self.body, 'dynamic'); self.body.velocity.set(0, -1, 0); state = 'fall'; t = 0; }
          } else if (state === 'fall' || state === 'gone') {
            t += dt;
            if (state === 'fall' && self.position.y < home.y - 25) { state = 'gone'; self.visible = false; self.body.enabled = false; }
            if (p.comesBack > 0 && t >= p.comesBack) reset();
          }
        },
      };
    }
    case 'breakable': return {
      _label: 'Breaks when hit',
      onCollision(other, info) { if ((info?.speed || 0) >= (+p.strength || 6) && !other.has('debris')) self.after(0.01, () => breakApart(g, self, other, p)); },
      onDamage(n, from) { self.after(0.01, () => breakApart(g, self, from, p)); },
    };
    case 'explosive': {
      let armed = true;
      const boom = (delay) => { if (!armed) return; armed = false; self.after(delay, () => { if (!self.alive) return; const at = self.position.clone(); self.destroy(); explosion(g, at, { radius: p.radius, force: p.force, damage: p.damage, source: self, sound: true }); }); };
      return {
        _label: 'Explodes',
        onCollision(other, info) { if ((info?.speed || 0) >= (+p.strength || 5) && !other.has('debris')) boom(0.02); },
        onDamage() { boom(0.15); }, // caught in a blast: a short fuse, so chains go off one after another
      };
    }
    case 'enemy': {
      let hurtCool = 0, chasing = false;
      const touchPlayer = (pl, info) => {
        if (hurtCool > 0 || g.ended) return;
        const h = self.body?.size?.y || 1;
        if (p.stomp && !(g.is2D && g.view2D === 'top') && pl.position.y > self.position.y + h * 0.35 && (!info || info.normal.y < -0.3)) { // jumped on it (seen from above, nothing is on top)
          pl.body && (pl.body.velocity.y = 7); g.audio.sfx('jump'); hurtCool = 0.3; damage(g, self, 1, pl); return;
        }
        hurtCool = 0.6; hurtPlayer(g, pl, +p.damage || 1, self, 'Caught!');
      };
      return {
        _label: 'Enemy',
        start() { self.tags.add('enemy'); if (self._hp == null) setHealth(g, self, Math.max(1, +p.health || 1), Math.max(1, +p.health || 1)); self._points = +p.points || 0; },
        update(dt) {
          hurtCool -= dt;
          const pl = g.sceneApi().player; if (!pl || pl === self) return;
          const d = self.distanceTo(pl);
          const smart = p.smart !== false; chasing = d < p.range * (chasing && smart ? 1.5 : 1); // once it has seen the player, a way around may lead it a little farther off first
          if (chasing && d > 0.6) self._seek(pl, p.speed, dt, smart); else self.move(0, 0, 0);
          if (hurtCool <= 0 && d < 3 && (pl._invUntil || 0) <= now(g) && g.physics.touching(self.body, pl.body)) touchPlayer(pl, null);
        },
        onCollision(other, info) { if (isPlayer(other)) touchPlayer(other, info); },
      };
    }
    case 'powerup': return {
      _label: 'Power-up',
      update(dt) { if (g.is2D) { self._bobT = (self._bobT || 0) + dt; self.position.y += (Math.sin(self._bobT * 3) - Math.sin((self._bobT - dt) * 3)) * 0.08; } else self.rotation.y += dt * 2; }, // 2D: floats (a picture turning edge-on would vanish)
      onTrigger(other) { if (!isPlayer(other) || self._got) return; self._got = true; applyPowerup(g, other, p); g.audio.sfx('powerup'); g.burst('stars', self.position, { count: 18 }); self.destroy(); },
      onCollision(other) { this.onTrigger(other); },
    };
  }
  return null;
}
/** Behaviors that are trigger areas by default (things pass through and set them off). */
export const TRIGGER_BEHAVIORS = new Set(['collectible', 'goal', 'checkpoint', 'key', 'powerup', 'teleporter']);
