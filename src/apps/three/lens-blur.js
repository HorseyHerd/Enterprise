// Lens blur for renders: depth of field from a real lens (focal length, f-stop, focus distance, sensor).
// Each pixel blurs by the size of its circle of confusion (see lens.js blurScale), gathered over a golden-angle spiral
// so out-of-focus highlights become soft discs; what is behind never spills onto what is in front of it.
// Works as a pass of three.js's EffectComposer (it draws the scene's depth itself).
import * as THREE from 'three';

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FRAG = `
#include <packing>
uniform sampler2D tColor; uniform sampler2D tDepth;
uniform vec2 texel; uniform float nearClip; uniform float farClip;
uniform float focusDist; uniform float scalePx; uniform float maxPx; uniform float samples;
varying vec2 vUv;
const float GOLDEN = 2.39996323;
float distAt(vec2 uv) { return -perspectiveDepthToViewZ(unpackRGBAToDepth(texture2D(tDepth, uv)), nearClip, farClip); }
float blurAt(float d) { return min(maxPx, scalePx * abs(1.0 / focusDist - 1.0 / max(d, 0.001))); }
float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec4 c0 = texture2D(tColor, vUv);
  float cd = distAt(vUv); float cs = blurAt(cd);
  // how far to gather: this pixel's own blur, or a blurry thing in front of it whose blur reaches here
  float R = cs;
  for (int i = 0; i < 16; i++) {
    float r = maxPx * (i < 8 ? 0.4 : 0.9); float a = float(i) * 0.7853982 + (i < 8 ? 0.0 : 0.3927);
    vec2 uv = clamp(vUv + vec2(cos(a), sin(a)) * texel * r, vec2(0.0), vec2(1.0));
    float sd = distAt(uv); float ss = blurAt(sd);
    if (sd < cd && ss >= r * 0.8) R = max(R, ss);
  }
  R = min(R, maxPx);
  if (R < 0.5) { gl_FragColor = c0; return; }
  float step = clamp(R * R / (2.0 * samples), 0.08, 4.0);
  vec3 col = c0.rgb; float tot = 1.0;
  float radius = step; float ang = noise(gl_FragCoord.xy) * 6.2831853;
  for (int i = 0; i < 4096; i++) {
    if (radius >= R) break;
    vec2 uv = clamp(vUv + vec2(cos(ang), sin(ang)) * texel * radius, vec2(0.0), vec2(1.0));
    vec3 sc = texture2D(tColor, uv).rgb; float sd = distAt(uv); float ss = blurAt(sd);
    if (sd > cd) ss = clamp(ss, 0.0, cs * 2.0); // what is behind never spills onto what is in front
    float m = smoothstep(radius - 0.5, radius + 0.5, ss);
    col += mix(col / tot, sc, m); tot += 1.0;
    radius += step / radius; ang += GOLDEN;
  }
  gl_FragColor = vec4(col / tot, c0.a);
}`;

/**
 * lens() is asked before every frame and returns { focus (metres), scale (blur radius as a share of the width per
 * unit of |1/focus − 1/distance|), nearest (metres to the nearest thing, for the largest blur), samples } or null for no blur.
 */
export function lensBlurPass(scene, camera, lens) {
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, blending: THREE.NoBlending });
  const rtDepth = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const mat = new THREE.ShaderMaterial({
    uniforms: { tColor: { value: null }, tDepth: { value: null }, texel: { value: new THREE.Vector2(1, 1) }, nearClip: { value: 0.1 }, farClip: { value: 2000 }, focusDist: { value: 5 }, scalePx: { value: 0 }, maxPx: { value: 1 }, samples: { value: 500 } },
    vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  const qScene = new THREE.Scene(); qScene.add(quad); const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const copy = new THREE.ShaderMaterial({ uniforms: { tColor: { value: null } }, vertexShader: VERT, fragmentShader: 'uniform sampler2D tColor; varying vec2 vUv; void main() { gl_FragColor = texture2D(tColor, vUv); }', depthTest: false, depthWrite: false });
  let width = 1, height = 1; const clear = new THREE.Color();
  return {
    enabled: true, needsSwap: true, clear: false, renderToScreen: false, isLensBlur: true,
    setSize(w, h) { width = Math.max(1, w); height = Math.max(1, h); rtDepth.setSize(width, height); mat.uniforms.texel.value.set(1 / width, 1 / height); },
    render(renderer, writeBuffer, readBuffer) {
      const L = lens(); const out = this.renderToScreen ? null : writeBuffer;
      const focus = Math.max(0.05, L?.focus || 5), scalePx = L ? L.scale * width : 0; // the largest blur: far away, or the nearest thing
      const maxPx = L ? Math.min(width * 0.035, Math.max(scalePx / focus, L.nearest ? scalePx * Math.abs(1 / focus - 1 / Math.max(0.01, L.nearest)) : 0)) : 0;
      if (!L || maxPx < 0.6) { quad.material = copy; copy.uniforms.tColor.value = readBuffer.texture; renderer.setRenderTarget(out); renderer.render(qScene, qCam); quad.material = mat; return; }
      // the scene's depth (no sky, no fog colour: only distances)
      const ov = scene.overrideMaterial, bg = scene.background; renderer.getClearColor(clear); const ca = renderer.getClearAlpha();
      const shadows = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; // the shadows are already drawn for this frame
      scene.overrideMaterial = depthMat; scene.background = null; renderer.setClearColor(0xffffff, 1); renderer.setRenderTarget(rtDepth); renderer.clear(); renderer.render(scene, camera);
      scene.overrideMaterial = ov; scene.background = bg; renderer.setClearColor(clear, ca); renderer.shadowMap.autoUpdate = shadows;
      const u = mat.uniforms; u.tColor.value = readBuffer.texture; u.tDepth.value = rtDepth.texture; u.nearClip.value = camera.near; u.farClip.value = camera.far;
      u.focusDist.value = focus; u.scalePx.value = scalePx; u.maxPx.value = maxPx;
      u.samples.value = L.samples || 500; // about this many taps for the largest blur, fewer for small ones
      renderer.setRenderTarget(out); renderer.render(qScene, qCam);
    },
    dispose() { rtDepth.dispose(); mat.dispose(); copy.dispose(); depthMat.dispose(); quad.geometry.dispose(); },
  };
}
