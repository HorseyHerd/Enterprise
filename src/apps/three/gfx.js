// Enterprise Engine graphics: quality levels, the finished look of a game (soft contact shadows, glow, color
// grading, vignette, film grain, smooth edges, pixel art) and sun shadows that follow the action.
import * as THREE from 'three';
import { EffectComposer, RenderPass, UnrealBloomPass, OutputPass, ShaderPass, SMAAPass, GTAOPass, RenderPixelatedPass } from 'three/addons';

/** What each quality level turns on. pixelRatio multiplies the screen's own, up to maxPixelRatio. */
export const QUALITY = {
  low: { label: 'Low (fastest)', pixelRatio: 0.75, maxPixelRatio: 1, shadowMap: 1024, softShadows: false, shadowArea: 22, post: false, ao: false, smaa: false, aoSamples: 0 },
  medium: { label: 'Medium', pixelRatio: 1, maxPixelRatio: 1.25, shadowMap: 2048, softShadows: true, shadowArea: 26, post: true, ao: false, smaa: true, aoSamples: 0 },
  high: { label: 'High', pixelRatio: 1, maxPixelRatio: 1.75, shadowMap: 2048, softShadows: true, shadowArea: 30, post: true, ao: true, smaa: true, aoSamples: 8 },
  ultra: { label: 'Ultra (best looking)', pixelRatio: 1, maxPixelRatio: 2, shadowMap: 4096, softShadows: true, shadowArea: 40, post: true, ao: true, smaa: true, aoSamples: 16 },
};
export const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra'];
const UP_Z = new THREE.Vector3(0, 0, 1);

/** Ready-made looks: color grading on top of the scene's own lighting. */
export const LOOKS = {
  natural: { label: 'Natural' },
  vivid: { label: 'Vivid', saturation: 1.28, contrast: 1.08 },
  warm: { label: 'Warm sunshine', warmth: 0.35, saturation: 1.08, contrast: 1.03 },
  cool: { label: 'Cool', warmth: -0.32, saturation: 0.95, contrast: 1.02 },
  moody: { label: 'Moody', saturation: 0.72, contrast: 1.16, lift: [0, 0.015, 0.045], vignette: 0.45 },
  dreamy: { label: 'Dreamy', saturation: 1.06, contrast: 0.97, warmth: 0.12, bloom: 0.22, vignette: 0.2 },
  noir: { label: 'Black and white', saturation: 0, contrast: 1.28, vignette: 0.5, grain: 0.05 },
  film: { label: 'Old film', saturation: 0.62, warmth: 0.45, contrast: 0.94, grain: 0.11, vignette: 0.55 },
  pixel: { label: 'Pixel art', pixel: 4, saturation: 1.12, contrast: 1.04 },
};

/** The quality to use when a game asks for 'auto': a guess from the graphics chip, refined while playing. */
export function pickQuality(renderer, wanted = 'auto') {
  if (QUALITY[wanted]) return wanted;
  const gl = renderer.getContext();
  if (!renderer.capabilities.isWebGL2) return 'low';
  let chip = '';
  try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); chip = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); } catch { /* hidden by the browser */ }
  if (/swiftshader|llvmpipe|software|basic render/i.test(chip)) return 'low';
  const phone = matchMedia?.('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
  if (phone || /mali|adreno [1-5]|powervr|intel.*(hd|uhd) graphics [1-5]/i.test(chip)) return 'medium';
  return 'high';
}

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, contrast: { value: 1 }, saturation: { value: 1 }, warmth: { value: 0 }, vignette: { value: 0 }, grain: { value: 0 }, lift: { value: new THREE.Vector3() }, time: { value: 0 }, resolution: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float contrast, saturation, warmth, vignette, grain, time; uniform vec3 lift; uniform vec2 resolution;
    varying vec2 vUv;
    float rand(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv); vec3 col = c.rgb;
      col *= vec3(1.0 + warmth * 0.12, 1.0 + warmth * 0.02, 1.0 - warmth * 0.14);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, saturation);
      col = (col - 0.5) * contrast + 0.5;
      col += lift * (1.0 - clamp(col, 0.0, 1.0));
      vec2 d = (vUv - 0.5) * vec2(resolution.x / max(resolution.y, 1.0), 1.0) * 0.82;
      col *= mix(1.0, smoothstep(0.95, 0.25, length(d)), vignette);
      if (grain > 0.0) col += (rand(vUv * resolution + fract(time) * 61.0) - 0.5) * grain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};

/**
 * How a game draws each frame. Returns { render(dt), setSize(w, h), dispose(), passes }.
 * settings: the scene settings (look, bloom, vignette, ao, aoStrength).
 */
export function createPipeline(renderer, scene, camera, settings = {}, { quality = 'high', width = 1, height = 1 } = {}) {
  const q = QUALITY[quality] || QUALITY.high; const look = LOOKS[settings.look] || LOOKS.natural;
  const grade = { contrast: look.contrast ?? 1, saturation: look.saturation ?? 1, warmth: look.warmth ?? 0, vignette: settings.vignette ?? look.vignette ?? 0, grain: look.grain ?? 0, lift: look.lift || [0, 0, 0] };
  const graded = grade.contrast !== 1 || grade.saturation !== 1 || grade.warmth !== 0 || grade.vignette > 0 || grade.grain > 0 || grade.lift.some(Boolean);
  const bloom = (settings.bloom || 0) + (look.bloom || 0); const pixel = look.pixel || 0;
  if (!(q.post || bloom > 0 || graded || pixel)) return { composer: null, passes: [], render() { renderer.render(scene, camera); }, setSize() { }, dispose() { } };
  const composer = new EffectComposer(renderer); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(width, height);
  const passes = [];
  if (pixel) composer.addPass(new RenderPixelatedPass(pixel, scene, camera, { normalEdgeStrength: 0.35, depthEdgeStrength: 0.45 }));
  else composer.addPass(new RenderPass(scene, camera));
  if (q.ao && settings.ao !== false && !pixel) {
    const ao = new GTAOPass(scene, camera, width, height);
    ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1, thickness: 1, scale: 1, samples: q.aoSamples });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: q.aoSamples });
    ao.blendIntensity = THREE.MathUtils.clamp(settings.aoStrength ?? 1, 0, 2); composer.addPass(ao); passes.push('ao');
  }
  if (bloom > 0) { composer.addPass(new UnrealBloomPass(new THREE.Vector2(width, height), bloom, 0.4, 0.82)); passes.push('bloom'); }
  composer.addPass(new OutputPass());
  let gp = null;
  if (graded) {
    gp = new ShaderPass(GradeShader); const u = gp.uniforms;
    u.contrast.value = grade.contrast; u.saturation.value = grade.saturation; u.warmth.value = grade.warmth; u.vignette.value = grade.vignette; u.grain.value = grade.grain; u.lift.value.fromArray(grade.lift);
    composer.addPass(gp); passes.push('grade');
  }
  if (q.smaa && !pixel) { const pr = renderer.getPixelRatio(); composer.addPass(new SMAAPass(width * pr, height * pr)); passes.push('smaa'); }
  if (pixel) passes.push('pixel');
  const size = (w, h) => { if (gp) gp.uniforms.resolution.value.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio()); };
  size(width, height);
  return {
    composer, passes,
    render(dt = 0) { if (gp) gp.uniforms.time.value += dt; composer.render(dt); },
    setSize(w, h) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); size(w, h); },
    dispose() { for (const p of composer.passes) p.dispose?.(); composer.dispose(); },
  };
}

/** Sets a renderer's shadows and sharpness for a quality level. */
export function applyQuality(renderer, quality, scene) {
  const q = QUALITY[quality] || QUALITY.high;
  renderer.setPixelRatio(Math.min(q.maxPixelRatio, (globalThis.devicePixelRatio || 1) * q.pixelRatio));
  renderer.shadowMap.type = q.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  scene?.traverse((o) => { if (o.isLight && o.castShadow && o.shadow) { o.shadow.mapSize.set(q.shadowMap, q.shadowMap); o.shadow.map?.dispose(); o.shadow.map = null; } });
  return q;
}

/**
 * Sun shadows that follow the action: each shadow-casting sun keeps its direction but is centered on a focus point
 * (the player, or what the camera looks at), snapped to the shadow map's pixels so the edges do not shimmer.
 */
export class ShadowFollower {
  constructor(scene, { area = 30 } = {}) {
    this.items = [];
    scene.traverse((o) => {
      if (!o.isDirectionalLight || !o.castShadow || o.userData.rec?.keys) return;
      o.updateMatrixWorld(); o.target.updateMatrixWorld();
      const p = o.getWorldPosition(new THREE.Vector3()), t = o.target.getWorldPosition(new THREE.Vector3());
      const off = p.sub(t); const dist = Math.max(20, off.length()); const own = o.userData.rec?.light?.shadowArea;
      const a = Math.max(area, own || 0); Object.assign(o.shadow.camera, { left: -a, right: a, top: a, bottom: -a, near: 0.5, far: dist + a * 2 }); o.shadow.camera.updateProjectionMatrix();
      if (o.parent && !o.parent.isScene) return; // lights inside other objects stay where they are
      this.items.push({ light: o, dir: off.normalize(), dist, area: a });
    });
    this._m = new THREE.Matrix4(); this._inv = new THREE.Matrix4(); this._v = new THREE.Vector3(); this._o = new THREE.Vector3();
  }
  /** Change the direction light comes from (the sun moving through the day). */
  setDirection(light, dir) { const it = this.items.find((x) => x.light === light); if (it) it.dir.copy(dir).normalize(); }
  update(focus) {
    for (const it of this.items) {
      const { light, dir, dist, area } = it; const texel = (2 * area) / light.shadow.mapSize.x;
      this._m.lookAt(this._o.set(0, 0, 0), this._v.copy(dir).negate(), Math.abs(dir.y) > 0.99 ? UP_Z : THREE.Object3D.DEFAULT_UP);
      this._inv.copy(this._m).invert();
      const f = this._v.copy(focus).applyMatrix4(this._inv); f.x = Math.round(f.x / texel) * texel; f.y = Math.round(f.y / texel) * texel; f.applyMatrix4(this._m);
      light.target.position.copy(f); light.position.copy(f).addScaledVector(dir, dist);
      light.target.updateMatrixWorld(); light.updateMatrixWorld();
    }
  }
}
