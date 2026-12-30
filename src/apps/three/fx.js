// Enterprise water and particle effects, shared by the 3D editor and games.
// Particles are moved by the graphics card: the computer only writes each new particle once.
import * as THREE from 'three';

/* ============================== Water ============================== */
const WATER_TIME = { value: 0 }; // one clock for every water surface
export function setWaterTime(t) { WATER_TIME.value = t; }
export const isWaterRecord = (rec) => rec?.type === 'mesh' && rec.material?.preset === 'water';

/**
 * Turns a standard material into moving water: small waves that catch the sun and reflect the sky, deep color
 * when you look down into it, brighter and more mirror-like toward the horizon. s: { deepColor, waves, opacity }.
 */
export function makeWater(mat, s = {}) {
  mat.roughness = Math.min(mat.roughness ?? 0.05, 0.08); mat.metalness = 0;
  const opacity = s.opacity ?? 0.86; mat.transparent = opacity < 1; mat.opacity = opacity; mat.depthWrite = true;
  const deep = new THREE.Color(s.deepColor || '#05283e'); const waves = s.waves ?? 1;
  mat.customProgramCacheKey = () => 'enterprise-water';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWaterTime = WATER_TIME; sh.uniforms.uWaves = { value: waves }; sh.uniforms.uDeep = { value: deep };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWaterPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWaterPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWaterPos; uniform float uWaterTime; uniform float uWaves; uniform vec3 uDeep;
vec2 waterWave(vec2 p, vec2 d, float k, float w, float a) { return d * (a * k * cos(dot(d, p) * k + uWaterTime * w)); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 wn = (vec4(normal, 0.0) * viewMatrix).xyz; float up = smoothstep(0.35, 0.8, wn.y); // only the top is wavy
  vec2 p = vWaterPos.xz; float far = smoothstep(8.0, 45.0, length(vViewPosition)); // small ripples fade with distance (no stripes far away)
  vec2 g = waterWave(p, vec2(0.96, 0.28), 0.8, 1.1, 0.06) + waterWave(p, vec2(-0.45, 0.89), 1.6, 1.7, 0.035) + (1.0 - 0.6 * far) * waterWave(p, vec2(0.6, -0.8), 3.2, 2.6, 0.018)
    + (1.0 - far) * (waterWave(p, vec2(-0.94, -0.34), 6.1, 3.7, 0.009) + waterWave(p, vec2(0.2, 0.98), 11.3, 5.3, 0.0045) + waterWave(p, vec2(0.83, 0.56), 17.0, 7.1, 0.0026));
  vec3 nW = normalize(vec3(-g.x * uWaves * (1.0 - 0.5 * far), 1.0, -g.y * uWaves * (1.0 - 0.5 * far)));
  normal = normalize(mix(normal, normalize((viewMatrix * vec4(nW, 0.0)).xyz), up));
  float facing = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, uDeep, facing * 0.72 * up);
  diffuseColor.a = mix(diffuseColor.a, 1.0, pow(1.0 - facing, 3.0));
}`);
  };
  mat.userData.water = true;
  return mat;
}

/* ============================== Particles ============================== */
// look: soft | spark | square | ring | streak. blend: add (glows) | normal. spread: 0 = straight along the emitter's
// up direction, 1 = every direction. gravity: up (+) or down (−) in m/s². area: [width, height, depth] where new
// particles appear (0 = from a point). drag slows them down; wobble makes them drift; inherit: share of the emitter's
// own speed they keep.
export const PARTICLE_PRESETS = {
  fire: { label: 'Fire', icon: 'flame', rate: 60, life: 0.9, speed: 1.3, spread: 0.16, size: 0.75, sizeEnd: 0.2, color: '#ffc451', color2: '#ff2200', gravity: 2.2, drag: 0.6, area: [0.5, 0, 0.5], look: 'soft', blend: 'add', alpha: 0.32, wobble: 0.15 },
  smoke: { label: 'Smoke', icon: 'cloud', rate: 12, life: 4, speed: 0.7, spread: 0.2, size: 1.2, sizeEnd: 3.6, color: '#7a7a7a', color2: '#3a3a3a', gravity: 0.35, drag: 0.4, area: [0.4, 0, 0.4], look: 'soft', blend: 'normal', alpha: 0.4, wobble: 0.5 },
  sparks: { label: 'Sparks', icon: 'sparkles', rate: 45, life: 0.9, speed: 5.5, spread: 0.45, size: 0.12, sizeEnd: 0.04, color: '#fff3b0', color2: '#ff7a00', gravity: -9.8, drag: 0.4, look: 'spark', blend: 'add', alpha: 1 },
  magic: { label: 'Magic sparkles', icon: 'wand-sparkles', rate: 30, life: 1.8, speed: 0.6, spread: 1, size: 0.28, sizeEnd: 0.05, color: '#7fd4ff', color2: '#c77dff', gravity: 0.4, drag: 0.8, area: [0.8, 0.8, 0.8], look: 'spark', blend: 'add', alpha: 0.8, wobble: 0.3 },
  rain: { label: 'Rain', icon: 'cloud-rain', rate: 900, life: 1.1, speed: 14, spread: 0.02, size: 0.35, sizeEnd: 0.35, color: '#a9c7ee', color2: '#a9c7ee', gravity: -4, direction: 'down', area: [30, 0, 30], look: 'streak', blend: 'normal', alpha: 0.45, follow: 'camera' },
  snow: { label: 'Snow', icon: 'snowflake', rate: 160, life: 7, speed: 1.1, spread: 0.1, size: 0.14, sizeEnd: 0.14, color: '#ffffff', color2: '#eef4ff', gravity: -0.2, direction: 'down', drag: 0.1, area: [30, 0, 30], look: 'soft', blend: 'normal', alpha: 0.95, wobble: 0.8, follow: 'camera' },
  fountain: { label: 'Fountain', icon: 'droplets', rate: 140, life: 1.5, speed: 6.5, spread: 0.09, size: 0.14, sizeEnd: 0.08, color: '#d8f1ff', color2: '#7fc3ef', gravity: -9.8, look: 'soft', blend: 'normal', alpha: 0.85 },
  dust: { label: 'Dust', icon: 'wind', rate: 10, life: 5, speed: 0.15, spread: 1, size: 0.5, sizeEnd: 1.4, color: '#cdb491', color2: '#cdb491', gravity: 0.05, drag: 0.3, area: [8, 1, 8], look: 'soft', blend: 'normal', alpha: 0.22, wobble: 0.6 },
  confetti: { label: 'Confetti', icon: 'party-popper', rate: 70, life: 3.2, speed: 6, spread: 0.35, size: 0.16, sizeEnd: 0.16, color: '#ff4d6d', color2: '#ffd23f', gravity: -3.5, drag: 1.2, look: 'square', blend: 'normal', alpha: 1, wobble: 0.5, colorful: true },
  bubbles: { label: 'Bubbles', icon: 'circle-dot', rate: 9, life: 3.5, speed: 0.7, spread: 0.15, size: 0.22, sizeEnd: 0.3, color: '#dff4ff', color2: '#ffffff', gravity: 0.25, drag: 0.5, area: [0.6, 0, 0.6], look: 'ring', blend: 'normal', alpha: 0.75, wobble: 0.35 },
  fireflies: { label: 'Fireflies', icon: 'sparkle', rate: 6, life: 6, speed: 0.25, spread: 1, size: 0.16, sizeEnd: 0.16, color: '#d6ff6b', color2: '#a8ff3e', gravity: 0, drag: 0.2, area: [10, 3, 10], look: 'spark', blend: 'add', alpha: 1, wobble: 1.2, blink: true },
  steam: { label: 'Steam', icon: 'cloud', rate: 18, life: 2.2, speed: 0.9, spread: 0.15, size: 0.4, sizeEnd: 1.6, color: '#f4f6f8', color2: '#dfe4ea', gravity: 0.6, drag: 0.6, area: [0.3, 0, 0.3], look: 'soft', blend: 'normal', alpha: 0.28, wobble: 0.4 },
  // One-off effects (scene.burst and explosions):
  explosion: { label: 'Explosion', icon: 'flame', burst: 80, life: 0.8, speed: 7, spread: 1, size: 1.1, sizeEnd: 0.3, color: '#ffc44d', color2: '#e02000', gravity: 1, drag: 3, area: [0.6, 0.6, 0.6], look: 'soft', blend: 'add', alpha: 0.3 },
  puff: { label: 'Smoke puff', icon: 'cloud', burst: 24, life: 1.8, speed: 2.2, spread: 1, size: 1.3, sizeEnd: 3, color: '#5f5f5f', color2: '#2c2c2c', gravity: 0.6, drag: 2.2, area: [0.6, 0.6, 0.6], look: 'soft', blend: 'normal', alpha: 0.5 },
  splash: { label: 'Splash', icon: 'droplets', burst: 40, life: 0.9, speed: 4, spread: 0.45, size: 0.16, sizeEnd: 0.08, color: '#e6f6ff', color2: '#9fd3f5', gravity: -9.8, area: [0.6, 0, 0.6], look: 'soft', blend: 'normal', alpha: 0.9 },
  hit: { label: 'Hit sparks', icon: 'zap', burst: 18, life: 0.35, speed: 5, spread: 1, size: 0.12, sizeEnd: 0.03, color: '#ffffff', color2: '#ffd36a', gravity: -4, drag: 2, look: 'spark', blend: 'add', alpha: 1 },
  stars: { label: 'Star burst', icon: 'star', burst: 30, life: 0.9, speed: 3.5, spread: 1, size: 0.25, sizeEnd: 0.02, color: '#fff7a1', color2: '#ffb347', gravity: -2, drag: 2, look: 'spark', blend: 'add', alpha: 1 },
};
export const LOOPING_EFFECTS = Object.keys(PARTICLE_PRESETS).filter((k) => !PARTICLE_PRESETS[k].burst);
export const BURST_EFFECTS = Object.keys(PARTICLE_PRESETS).filter((k) => PARTICLE_PRESETS[k].burst);
const LOOKS = { soft: 0, spark: 1, square: 2, ring: 3, streak: 4 };
export const PARTICLE_LOOKS = LOOKS;
const CONFETTI = ['#ff4d6d', '#ffd23f', '#3bceac', '#4d96ff', '#b388ff', '#ff9f1c'].map((c) => new THREE.Color(c));
const MAX_PARTICLES = 12000;

const VERT = `
attribute vec3 aStart; attribute vec3 aVel; attribute float aBirth; attribute float aSeed; attribute vec3 aColor;
uniform float uTime, uLife, uSize, uSizeEnd, uScale, uDrag, uWobble; uniform vec3 uGravity;
varying float vT; varying float vSeed; varying vec3 vColor; varying float vStretch;
#include <fog_pars_vertex>
void main() {
  float age = uTime - aBirth; float t = age / uLife;
  if (t < 0.0 || t > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vT = 1.0; return; }
  float k = max(uDrag, 1e-3); float travel = (1.0 - exp(-k * age)) / k;
  vec3 p = aStart + aVel * travel + 0.5 * uGravity * age * age;
  p.x += sin(age * 1.9 + aSeed * 40.0) * uWobble * min(age, 1.0); p.z += cos(age * 1.6 + aSeed * 31.0) * uWobble * min(age, 1.0);
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float size = mix(uSize, uSizeEnd, t) * (0.7 + 0.6 * fract(aSeed * 7.13));
  gl_PointSize = size * uScale / max(0.05, -mvPosition.z);
  vT = t; vSeed = aSeed; vColor = aColor;
  #include <fog_vertex>
}`;
const FRAG = `
uniform vec3 uColor, uColor2; uniform float uAlpha, uTime; uniform int uLook; uniform bool uColorful, uBlink;
varying float vT; varying float vSeed; varying vec3 vColor;
#include <fog_pars_fragment>
void main() {
  vec2 c = gl_PointCoord - 0.5; float d = length(c) * 2.0; float a;
  if (uLook == 0) a = pow(max(0.0, 1.0 - d), 1.6);
  else if (uLook == 1) a = pow(max(0.0, 1.0 - d), 3.0) + 0.6 * max(0.0, 1.0 - d * 4.0);
  else if (uLook == 2) { float r = vSeed * 6.2831 + vT * 9.0; vec2 q = mat2(cos(r), -sin(r), sin(r), cos(r)) * c; a = step(abs(q.x), 0.42) * step(abs(q.y), 0.22); }
  else if (uLook == 3) a = smoothstep(0.16, 0.0, abs(d - 0.72)) + 0.12 * step(d, 0.72);
  else a = smoothstep(0.1, 0.0, abs(c.x)) * smoothstep(0.5, 0.3, abs(c.y));
  float fade = smoothstep(0.0, 0.08, vT) * (1.0 - smoothstep(0.6, 1.0, vT));
  vec3 col = uColorful ? vColor : mix(uColor, uColor2, vT);
  float blink = uBlink ? smoothstep(0.2, 0.9, sin(uTime * 2.3 + vSeed * 50.0) * 0.5 + 0.5) : 1.0;
  gl_FragColor = vec4(col, a * fade * uAlpha * blink);
  if (gl_FragColor.a < 0.004) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export const PARTICLE_FRAG = FRAG; // the looks, shared with the film particles (particle-sim.js)

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _up = new THREE.Vector3(), _size = new THREE.Vector2();

/**
 * A particle emitter. It is an object like any other (move it, parent it to a car), while its particles live in
 * the world, so smoke stays behind a moving car. Settings: see PARTICLE_PRESETS; preset fills in the rest.
 */
export class Emitter extends THREE.Object3D {
  constructor(settings = {}) {
    super();
    this.isEmitter = true; this.type = 'Emitter';
    this.clock = 0; this.acc = 0; this.head = 0; this.emitting = true; this.done = false; this._last = new THREE.Vector3(); this._lastSet = false;
    this.velocity = new THREE.Vector3();
    this.configure(settings);
  }
  /** Change settings (a preset name fills in everything not given). */
  configure(settings = {}) {
    const base = PARTICLE_PRESETS[settings.preset] || PARTICLE_PRESETS.fire;
    const s = (this.settings = { ...base, ...settings });
    const burst = +s.burst || 0;
    const cap = Math.min(MAX_PARTICLES, Math.max(16, Math.ceil(burst || (+s.rate || 0) * (+s.life || 1) * 1.15 + 8)));
    if (!this.points || this.capacity !== cap) this._allocate(cap);
    const u = this.material.uniforms;
    u.uLife.value = Math.max(0.05, +s.life || 1); u.uSize.value = +s.size || 0.2; u.uSizeEnd.value = s.sizeEnd ?? u.uSize.value;
    u.uColor.value.set(s.color || '#ffffff'); u.uColor2.value.set(s.color2 || s.color || '#ffffff'); u.uAlpha.value = s.alpha ?? 1;
    u.uGravity.value.set(0, +s.gravity || 0, 0); u.uDrag.value = +s.drag || 0; u.uWobble.value = +s.wobble || 0;
    u.uLook.value = LOOKS[s.look] ?? 0; u.uColorful.value = !!s.colorful; u.uBlink.value = !!s.blink;
    const add = s.blend === 'add'; this.material.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending; this.material.needsUpdate = true;
    this.points.renderOrder = add ? 3 : 2;
    return this;
  }
  _allocate(cap) {
    this.capacity = cap; this.head = 0;
    const g = new THREE.BufferGeometry();
    const mk = (n, fill = 0) => { const a = new THREE.BufferAttribute(new Float32Array(cap * n).fill(fill), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 3), 3)); // unused (the shader works out where each particle is)
    g.boundingBox = new THREE.Box3(); // no size of its own: measuring the emitter (focus, bounds) ignores its particles
    g.setAttribute('aStart', mk(3)); g.setAttribute('aVel', mk(3)); g.setAttribute('aBirth', mk(1, -1e9)); g.setAttribute('aSeed', mk(1)); g.setAttribute('aColor', mk(3, 1));
    if (this.points) { this.points.geometry.dispose(); this.points.geometry = g; return; }
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uLife: { value: 1 }, uSize: { value: 0.2 }, uSizeEnd: { value: 0.2 }, uScale: { value: 400 }, uDrag: { value: 0 }, uWobble: { value: 0 }, uGravity: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color() }, uColor2: { value: new THREE.Color() }, uAlpha: { value: 1 }, uLook: { value: 0 }, uColorful: { value: false }, uBlink: { value: false } }]),
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true,
    });
    const pts = (this.points = new THREE.Points(g, this.material));
    pts.frustumCulled = false; pts.matrixAutoUpdate = false; pts.matrixWorldAutoUpdate = false; // particles are placed in the world
    pts.userData.helperFree = true; pts.raycast = () => {};
    pts.onBeforeRender = (renderer, scene, camera) => { renderer.getDrawingBufferSize(_size); const fov = camera.isPerspectiveCamera ? camera.fov : 50; this.material.uniforms.uScale.value = _size.y / (2 * Math.tan((fov * Math.PI) / 360)); };
    this.add(pts);
  }
  /** Writes one particle. */
  _spawn(birth, origin, q, inherit) {
    const s = this.settings; const i = this.head; this.head = (this.head + 1) % this.capacity;
    const g = this.points.geometry; const A = g.attributes;
    const area = s.area || [0, 0, 0]; const sc = this._scale;
    _v.set((Math.random() - 0.5) * (area[0] || 0) * sc.x, (Math.random() - 0.5) * (area[1] || 0) * sc.y, (Math.random() - 0.5) * (area[2] || 0) * sc.z).applyQuaternion(q).add(origin);
    // Direction: within a cone around the emitter's up (or down) axis.
    const spread = Math.min(1, Math.max(0, s.spread ?? 0.2)) * Math.PI; const cos = 1 - Math.random() * (1 - Math.cos(spread)); const sin = Math.sqrt(Math.max(0, 1 - cos * cos)); const phi = Math.random() * Math.PI * 2;
    _v2.set(sin * Math.cos(phi), cos, sin * Math.sin(phi));
    if (s.direction === 'down') _v2.y = -_v2.y;
    const speed = (+s.speed || 0) * (0.65 + Math.random() * 0.7);
    _v2.applyQuaternion(q).multiplyScalar(speed);
    if (inherit) _v2.addScaledVector(this.velocity, inherit);
    A.aStart.setXYZ(i, _v.x, _v.y, _v.z); A.aVel.setXYZ(i, _v2.x, _v2.y, _v2.z); A.aBirth.setX(i, birth); A.aSeed.setX(i, Math.random());
    if (s.colorful) { const c = CONFETTI[(Math.random() * CONFETTI.length) | 0]; A.aColor.setXYZ(i, c.r, c.g, c.b); }
  }
  _frame() { this.updateWorldMatrix(true, false); this.matrixWorld.decompose(_up, _q, _s); this._scale = _s; return _up; }
  _flush() { const A = this.points.geometry.attributes; for (const k of ['aStart', 'aVel', 'aBirth', 'aSeed', 'aColor']) A[k].needsUpdate = true; }
  /** Fill it as if it had been running for a while (so fire is already burning when a game starts). */
  prewarm() {
    const s = this.settings; this._warmed = true; if (s.burst) return this;
    const origin = this._frame().clone(); const q = _q.clone(); const life = Math.max(0.05, +s.life || 1); const n = Math.min(this.capacity, Math.round((+s.rate || 0) * life));
    for (let k = 0; k < n; k++) this._spawn(this.clock - life + (k / Math.max(1, n)) * life, origin, q, 0);
    this._flush(); this.material.uniforms.uTime.value = this.clock; return this;
  }
  /** Shoot out a number of particles at once. */
  burst(count) {
    const s = this.settings; const origin = this._frame().clone(); const q = _q.clone(); const n = Math.min(this.capacity, Math.max(1, Math.round(count ?? s.burst ?? Math.max(10, (s.rate || 40) * 0.6))));
    for (let k = 0; k < n; k++) this._spawn(this.clock, origin, q, this.settings.inherit || 0);
    this._flush(); this._burstEnd = this.clock + (+this.settings.life || 1);
  }
  start() { this.emitting = true; } stop() { this.emitting = false; }
  /** Empty it (every particle gone). */
  clear() { this.points.geometry.attributes.aBirth.array.fill(-1e9); this._flush(); this.acc = 0; }
  /** Editor: a still, full picture where the emitter stands (again after it moves). */
  showStill() {
    this.updateWorldMatrix(true, false);
    if (this._stillAt && this._stillAt.equals(this.matrixWorld)) return false;
    (this._stillAt ||= new THREE.Matrix4()).copy(this.matrixWorld); this.clear();
    if (this.settings.burst) { this.burst(); this.clock += (this.settings.life || 1) * 0.35; this.material.uniforms.uTime.value = this.clock; } else this.prewarm();
    return true;
  }
  /** Advance by dt seconds: new particles appear, old ones move on (on the graphics card). */
  update(dt) {
    if (dt <= 0) return;
    if (!this._warmed) { this._warmed = true; if (!this.settings.burst && this.settings.prewarm !== false) this.prewarm(); }
    this.clock += dt; const s = this.settings; const origin = this._frame();
    if (this._lastSet) this.velocity.subVectors(origin, this._last).multiplyScalar(1 / dt); this._last.copy(origin); this._lastSet = true;
    if (this.emitting && !s.burst && s.rate > 0) {
      this.acc += s.rate * dt; let n = Math.floor(this.acc); this.acc -= n; n = Math.min(n, this.capacity);
      if (n > 0) { const q = _q.clone(), o = origin.clone(); for (let k = 0; k < n; k++) this._spawn(this.clock - (dt * (n - 1 - k)) / n, o, q, s.inherit || 0); this._flush(); }
    }
    this.material.uniforms.uTime.value = this.clock;
    if (this._burstEnd != null && this.clock > this._burstEnd && (s.burst || !this.emitting)) this.done = true;
  }
  dispose() { this.points.geometry.dispose(); this.material.dispose(); }
}
