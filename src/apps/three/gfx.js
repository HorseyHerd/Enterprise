// Enterprise Engine graphics: quality levels, the finished look of a game (soft contact shadows, glow, sun rays,
// background blur, color grading, vignette, film grain, smooth and sharp edges, pixel art) and sun shadows that
// follow the action.
import * as THREE from 'three';
import { EffectComposer, RenderPass, UnrealBloomPass, OutputPass, ShaderPass, SMAAPass, GTAOPass, RenderPixelatedPass, BokehPass } from 'three/addons';

/**
 * What each quality level turns on. pixelRatio multiplies the screen's own, up to maxPixelRatio. sharpen: how much
 * edges are crisped after smoothing; rays: sun rays through gaps (raySamples steps); dof: background blur allowed.
 */
export const QUALITY = {
  low: { label: 'Low (fastest)', pixelRatio: 0.75, maxPixelRatio: 1, shadowMap: 1024, softShadows: false, shadowArea: 22, post: false, ao: false, smaa: false, aoSamples: 0, sharpen: 0, rays: false, raySamples: 0, dof: false },
  medium: { label: 'Medium', pixelRatio: 1, maxPixelRatio: 1.25, shadowMap: 2048, softShadows: true, shadowArea: 26, post: true, ao: false, smaa: true, aoSamples: 0, sharpen: 0.2, rays: false, raySamples: 0, dof: false },
  high: { label: 'High', pixelRatio: 1, maxPixelRatio: 1.75, shadowMap: 2048, softShadows: true, shadowArea: 30, post: true, ao: true, smaa: true, aoSamples: 8, sharpen: 0.25, rays: true, raySamples: 40, dof: true },
  ultra: { label: 'Ultra (best looking)', pixelRatio: 1, maxPixelRatio: 2, shadowMap: 4096, softShadows: true, shadowArea: 40, post: true, ao: true, smaa: true, aoSamples: 16, sharpen: 0.25, rays: true, raySamples: 64, dof: true },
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

const QUAD_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
// Contrast-adaptive sharpening: crisps edges that smoothing softened, more where the picture is flat, less where it
// already has contrast (so it does not ring). Runs last, on the finished picture.
const SharpenShader = {
  uniforms: { tDiffuse: { value: null }, amount: { value: 0.25 }, px: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float amount; uniform vec2 px; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv); vec3 e = c.rgb;
      vec3 b = texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb, d = texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb;
      vec3 f = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb, h = texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb;
      vec3 mn = min(e, min(min(b, d), min(f, h))), mx = max(e, max(max(b, d), max(f, h)));
      vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
      vec3 w = amp * (-1.0 / mix(8.0, 5.0, clamp(amount, 0.0, 1.0)));
      gl_FragColor = vec4(clamp((e + (b + d + f + h) * w) / (1.0 + 4.0 * w), 0.0, 1.0), c.a);
    }`,
};

/**
 * Sun rays: light streaming past trees, buildings and characters when the sun is in view. Draws what blocks the sky
 * in black at a quarter of the size, smears the bright sky near the sun outward from it, and adds that light to the
 * picture before it is toned (so glow and color grading treat it like real light).
 */
class SunRaysPass {
  constructor(scene, camera, { samples = 40 } = {}) {
    Object.assign(this, { enabled: true, needsSwap: true, clear: false, renderToScreen: false, scene, camera });
    this.mask = new THREE.WebGLRenderTarget(1, 1); this.rays = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.black = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false, side: THREE.DoubleSide });
    this.march = new THREE.ShaderMaterial({
      defines: { SAMPLES: Math.max(8, samples | 0) }, depthTest: false, depthWrite: false,
      uniforms: { tMask: { value: null }, sun: { value: new THREE.Vector2(0.5, 0.5) }, aspect: { value: 1 }, density: { value: 0.95 }, decay: { value: 0.97 }, glow: { value: 5 } },
      vertexShader: QUAD_VERT,
      fragmentShader: `
        uniform sampler2D tMask; uniform vec2 sun; uniform float aspect, density, decay, glow; varying vec2 vUv;
        void main() {
          vec2 uv = vUv; vec2 step = (uv - sun) * (density / float(SAMPLES)); float light = 1.0, sum = 0.0;
          for (int i = 0; i < SAMPLES; i++) {
            uv -= step; vec2 d = (uv - sun) * vec2(aspect, 1.0);
            sum += texture2D(tMask, clamp(uv, 0.001, 0.999)).r * exp(-dot(d, d) * glow) * light;
            light *= decay;
          }
          gl_FragColor = vec4(vec3(sum / float(SAMPLES)), 1.0);
        }`,
    });
    this.mix = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { tDiffuse: { value: null }, tRays: { value: null }, color: { value: new THREE.Color(1, 0.95, 0.85) }, strength: { value: 0 } },
      vertexShader: QUAD_VERT,
      fragmentShader: 'uniform sampler2D tDiffuse, tRays; uniform vec3 color; uniform float strength; varying vec2 vUv; void main() { vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(c.rgb + color * texture2D(tRays, vUv).r * strength, c.a); }',
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mix); this.quad.frustumCulled = false; this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.dir = new THREE.Vector3(0, 1, 0); this.amount = 1; this.strength = 1; this.lastStrength = 0;
    this._v = new THREE.Vector3(); this._f = new THREE.Vector3(); this._c = new THREE.Color();
  }
  setSize(w, h) { const qw = Math.max(1, Math.round(w / 4)), qh = Math.max(1, Math.round(h / 4)); this.mask.setSize(qw, qh); this.rays.setSize(qw, qh); this.march.uniforms.aspect.value = w / Math.max(1, h); }
  render(renderer, writeBuffer, readBuffer) {
    const cam = this.camera; cam.updateMatrixWorld();
    const facing = this._f.set(0, 0, -1).transformDirection(cam.matrixWorld).dot(this.dir);
    const p = this._v.setFromMatrixPosition(cam.matrixWorld).addScaledVector(this.dir, 1000).project(cam);
    const edge = Math.max(Math.abs(p.x), Math.abs(p.y)); const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const k = this.amount * this.strength * smooth(0.05, 0.35, facing) * (1 - smooth(1.0, 1.7, edge));
    this.lastStrength = k;
    if (k < 0.003) { this.needsSwap = false; return; } // the sun is behind the camera or down: nothing to add
    this.needsSwap = true;
    // 1. what blocks the sky, in black on white (no sky, fog or shadow updates)
    const sc = this.scene; const bg = sc.background, fog = sc.fog, om = sc.overrideMaterial, auto = renderer.shadowMap.autoUpdate;
    const oldColor = renderer.getClearColor(this._c).clone(), oldAlpha = renderer.getClearAlpha();
    const helpers = []; for (const o of sc.children) if (o.userData.envHelper && o.visible) { o.visible = false; helpers.push(o); } // the sun disc and stars are sky
    sc.background = null; sc.fog = null; sc.overrideMaterial = this.black; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.mask); renderer.setClearColor(0xffffff, 1); renderer.clear(); renderer.render(sc, cam);
    sc.background = bg; sc.fog = fog; sc.overrideMaterial = om; renderer.shadowMap.autoUpdate = auto; renderer.setClearColor(oldColor, oldAlpha);
    for (const o of helpers) o.visible = true;
    // 2. smear the sky near the sun outward from it
    const u = this.march.uniforms; u.tMask.value = this.mask.texture; u.sun.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
    this.quad.material = this.march; renderer.setRenderTarget(this.rays); renderer.render(this.quad, this.cam);
    // 3. add the light to the picture
    const m = this.mix.uniforms; m.tDiffuse.value = readBuffer.texture; m.tRays.value = this.rays.texture; m.strength.value = k;
    this.quad.material = this.mix; renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); renderer.render(this.quad, this.cam);
  }
  dispose() { this.mask.dispose(); this.rays.dispose(); this.black.dispose(); this.march.dispose(); this.mix.dispose(); this.quad.geometry.dispose(); }
}

/**
 * How a game draws each frame. Returns { render(dt), setSize(w, h), setSun(dir, color, amount), setFocus(distance),
 * setScale(renderScale), dispose(), passes }.
 * settings: the scene settings (look, bloom, vignette, ao, aoStrength, sunRays, dof, dofStrength, sharpen).
 * sky: true when the scene shows a sky with a sun (sun rays need one).
 */
export function createPipeline(renderer, scene, camera, settings = {}, { quality = 'high', width = 1, height = 1, sky = false, pixelArt = false } = {}) {
  const q = QUALITY[quality] || QUALITY.high; const look = LOOKS[settings.look] || LOOKS.natural;
  const grade = { contrast: look.contrast ?? 1, saturation: look.saturation ?? 1, warmth: look.warmth ?? 0, vignette: settings.vignette ?? look.vignette ?? 0, grain: look.grain ?? 0, lift: look.lift || [0, 0, 0] };
  const graded = grade.contrast !== 1 || grade.saturation !== 1 || grade.warmth !== 0 || grade.vignette > 0 || grade.grain > 0 || grade.lift.some(Boolean);
  const bloom = (settings.bloom || 0) + (look.bloom || 0); const pixel = look.pixel || 0;
  const wantRays = q.rays && sky && settings.sunRays !== false && !pixel, wantDof = q.dof && !!settings.dof && !pixel;
  const sharpBase = pixel ? 0 : settings.sharpen == null ? q.sharpen : THREE.MathUtils.clamp(+settings.sharpen || 0, 0, 1);
  const none = { composer: null, passes: [], render() { renderer.render(scene, camera); }, setSize() { }, setSun() { }, setFocus() { }, setScale() { }, dispose() { } };
  if (!(q.post || bloom > 0 || graded || pixel || wantRays || wantDof)) return none;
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
  let rays = null, dof = null;
  if (wantRays) { rays = new SunRaysPass(scene, camera, { samples: q.raySamples }); rays.strength = THREE.MathUtils.clamp(settings.sunRayStrength ?? 1, 0, 2); composer.addPass(rays); passes.push('rays'); }
  if (wantDof) {
    // Background blur: things nearer or farther than what the camera follows go soft, like a real lens.
    const strength = THREE.MathUtils.clamp(settings.dofStrength ?? 1, 0.1, 3);
    dof = new BokehPass(scene, camera, { focus: 10, aperture: 0.00022 * strength, maxblur: 0.0055 + 0.0015 * strength });
    const draw = dof.render.bind(dof);
    dof.render = (r, w, rd, dt, mask) => { // its depth picture needs no sky and no new shadows
      const bg = scene.background, auto = r.shadowMap.autoUpdate; scene.background = null; r.shadowMap.autoUpdate = false;
      try { draw(r, w, rd, dt, mask); } finally { scene.background = bg; r.shadowMap.autoUpdate = auto; }
    };
    composer.addPass(dof); passes.push('dof');
  }
  if (bloom > 0) { composer.addPass(new UnrealBloomPass(new THREE.Vector2(width, height), bloom, 0.4, 0.82)); passes.push('bloom'); }
  composer.addPass(new OutputPass());
  let gp = null;
  if (graded) {
    gp = new ShaderPass(GradeShader); const u = gp.uniforms;
    u.contrast.value = grade.contrast; u.saturation.value = grade.saturation; u.warmth.value = grade.warmth; u.vignette.value = grade.vignette; u.grain.value = grade.grain; u.lift.value.fromArray(grade.lift);
    composer.addPass(gp); passes.push('grade');
  }
  if (q.smaa && !pixel && !pixelArt) { const pr = renderer.getPixelRatio(); composer.addPass(new SMAAPass(width * pr, height * pr)); passes.push('smaa'); }
  let sharp = null, scale = 1;
  if (sharpBase > 0) { sharp = new ShaderPass(SharpenShader); composer.addPass(sharp); passes.push('sharpen'); }
  if (pixel) passes.push('pixel');
  const size = (w, h) => {
    const pr = renderer.getPixelRatio();
    if (gp) gp.uniforms.resolution.value.set(w * pr, h * pr);
    if (sharp) { sharp.uniforms.px.value.set(1 / Math.max(1, w * pr), 1 / Math.max(1, h * pr)); sharp.uniforms.amount.value = Math.min(1, sharpBase + (1 - scale) * 1.2); } // drawn smaller: sharpen more
  };
  size(width, height);
  let focus = 10, focusTarget = 10, w0 = width, h0 = height;
  return {
    composer, passes, rays, dof,
    render(dt = 0) {
      if (gp) gp.uniforms.time.value += dt;
      if (dof) { focus += (focusTarget - focus) * Math.min(1, dt * 6); dof.uniforms.focus.value = focus; }
      composer.render(dt);
    },
    setSize(w, h) { w0 = w; h0 = h; composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); size(w, h); },
    /** Where the sun is (a direction toward it), the color of its light and how much it shows (0 at night). */
    setSun(dir, color, amount = 1) { if (!rays) return; rays.dir.copy(dir).normalize(); if (color) rays.mix.uniforms.color.value.copy(color); rays.amount = amount; },
    /** How far away the sharp part of the picture is (background blur), eased so it does not jump. */
    setFocus(d) { if (Number.isFinite(d) && d > 0) { focusTarget = Math.max(0.5, d); if (!dof?._eased) { focus = focusTarget; if (dof) dof._eased = true; } } },
    setScale(s) { scale = THREE.MathUtils.clamp(+s || 1, 0.3, 1); size(w0, h0); },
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
