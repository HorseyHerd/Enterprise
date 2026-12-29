// Enterprise Character: how skin, eyes and hair catch light. These change three.js's own physically based
// materials a little (through onBeforeCompile) where real skin, eyes and hair behave differently from
// plastic: light spreads under skin, an eye is a wet dome over the iris, and hair shines in bands.
import * as THREE from 'three';

const C = THREE.ShaderChunk;

/** Replaces text in a shader chunk, or returns null if three.js changed and the text is not there once. */
function patch(src, pairs) {
  let s = src;
  for (const [a, b, all] of pairs) {
    const n = s.split(a).length - 1;
    if (n < 1 || (!all && n !== 1)) return null;
    s = all ? s.split(a).join(b) : s.replace(a, b);
  }
  return s;
}

const SHADOW_LINE = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
const RE_CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

// The key light's shadow is kept apart from the light, so skin can soften its edge where light spreads under it.
const LIGHTS_BEGIN = patch(C.lights_fragment_begin, [
  [SHADOW_LINE, 'charShadow = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;'],
  [RE_CALL, RE_CALL + ' charShadow = 1.0;', true],
]);

// Deep creases (the line between closed lips, the nostrils) are too narrow for the shadow map to darken, so the
// key light's shine reached into them and they showed as pale slits; the baked occlusion keeps it out
const CAVITY = '#ifdef USE_AOMAP\n\tcharCavity = texture2D( aoMap, vAoMapUv ).r;\n#endif\n';

const SKIN_DIRECT = patch(C.lights_physical_pars_fragment, [
  ['void RE_Direct_Physical(', `uniform vec3 uScatter; uniform float uDiffDetail;
float charShadow = 1.0; float charCavity = 1.0; vec3 charBaseN = vec3( 0.0, 0.0, 1.0 );
void RE_Direct_Physical(`],
  ['vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = dotNL * directLight.color * charShadow;'],
  // two layers of shine, as on real skin: a tight one from its oily film and a broad one from the layer under it
  ['reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );',
    `PhysicalMaterial lobeA = material; lobeA.roughness = clamp( material.roughness * 0.7, 0.0525, 1.0 );
	PhysicalMaterial lobeB = material; lobeB.roughness = clamp( material.roughness * 1.35, 0.0525, 1.0 );
	reflectedLight.directSpecular += irradiance * smoothstep( 0.12, 0.5, charCavity ) * ( 0.5 * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, lobeA ) + 0.5 * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, lobeB ) );`],
  // light that enters skin spreads under it before it leaves, red furthest: the shading turns soft and warm at
  // the edge of the light, fine bumps show in the shine more than in the shading, and shadow edges glow a little
  ['reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
    `vec3 nD = normalize( mix( charBaseN, geometryNormal, uDiffDetail ) );
	float ndl = dot( nD, directLight.direction );
	vec3 wrapped = clamp( ( vec3( ndl ) + uScatter ) / ( 1.0 + uScatter ), 0.0, 1.0 );
	float edge = 1.0 - smoothstep( -0.12, 0.22, ndl );
	float sh = clamp( mix( charShadow, 1.0, edge * 0.85 ), 0.0, 1.0 );
	vec3 shC = pow( vec3( sh ), vec3( 0.72, 1.0, 1.1 ) );
	reflectedLight.directDiffuse += wrapped * shC * directLight.color * BRDF_Lambert( material.diffuseColor );`],
]);

/**
 * Skin: light spreading under the surface, a two-layer shine and soft shadow edges. scatter: how far red,
 * green and blue light spread (0 = like paint); the viewer lowers it for grey or dead-looking skin.
 */
export function skinShading(mat, scatter = [0.42, 0.2, 0.13]) {
  const u = { uScatter: { value: new THREE.Vector3(...scatter) }, uDiffDetail: { value: 0.45 } };
  mat.userData.scatter = u;
  if (!LIGHTS_BEGIN || !SKIN_DIRECT) return mat; // three.js changed: plain physically based skin still works
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', SKIN_DIRECT)
      .replace('#include <lights_fragment_begin>', CAVITY + LIGHTS_BEGIN)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n\tcharBaseN = nonPerturbedNormal;');
  };
  mat.customProgramCacheKey = () => 'char-skin-1';
  return mat;
}
/** Sets how far light spreads under the skin (red, green, blue) and how much fine detail its shading keeps (0..1). */
export function setScatter(mat, rgb, detail = 0.45) {
  const u = mat.userData.scatter; if (!u) return;
  u.uScatter.value.set(rgb[0], rgb[1], rgb[2]); u.uDiffDetail.value = detail;
}

/* ---------------- eyes ---------------- */

/**
 * The eyeball under the lids: the lids and lashes shade its top and corners (the eye otherwise looks pasted
 * on and lit from inside). Its own frame faces +z with +y up.
 */
export function eyeShading(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEyeDir;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvEyeDir = normalize( position );');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEyeDir;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
	{
		vec3 d = normalize( vEyeDir );
		float occ = 1.0 - 0.62 * smoothstep( 0.02, 0.36, d.y ) - 0.22 * smoothstep( 0.08, 0.34, - d.y ) - 0.28 * smoothstep( 0.5, 0.85, abs( d.x ) );
		occ = clamp( occ, 0.18, 1.0 );
		reflectedLight.directDiffuse *= occ; reflectedLight.indirectDiffuse *= occ * occ;
		reflectedLight.directSpecular *= occ; reflectedLight.indirectSpecular *= occ;
	}`);
  };
  mat.customProgramCacheKey = () => 'char-eye-1';
  return mat;
}

/** The clear, wet surface over the eye: only reflections, added over the eyeball (it never hides it). */
export function corneaMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.035, metalness: 0, ior: 1.376, specularIntensity: 1, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEyeDir;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvEyeDir = normalize( position );');
    // the lids cover the top and bottom of the eye: no reflections there (they would float over the lids)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEyeDir;')
      .replace('#include <opaque_fragment>', `{ vec3 d = normalize( vEyeDir ); outgoingLight *= ( 1.0 - smoothstep( 0.3, 0.5, d.y ) ) * ( 1.0 - smoothstep( 0.32, 0.5, - d.y ) ) * smoothstep( -0.1, 0.25, d.z ); }
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'char-cornea-1';
  return m;
}

/**
 * Eyeball and cornea shapes for an eye of radius r facing +z: on the ball the iris lies nearly flat a little
 * behind the front (as in a real eye); the cornea is a clear dome over it, slightly proud of the ball.
 * limbus: the angle (degrees) from the front to the edge of the iris, as the eye texture paints it.
 */
export function eyeGeometries(r, limbus = 31) {
  const th = limbus * Math.PI / 180, ct = Math.cos(th), st = Math.sin(th);
  const ball = new THREE.SphereGeometry(r, 48, 36); ball.rotateX(Math.PI / 2);
  const bp = ball.attributes.position, bn = ball.attributes.normal;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i); const c = z / r; if (c <= ct) continue;
    const a = Math.acos(Math.min(1, c)), t = a / th; // 0 at the pupil, 1 at the iris's edge
    const zN = r * ct + r * (1 - ct) * 0.28 * (1 - t * t); // a shallow dome, highest at the pupil
    bp.setZ(i, zN);
    const nz = 1, nr = 0.28 * (1 - ct) * 2 * t / th * 0.15; const rho = Math.hypot(x, y) || 1;
    const nl = Math.hypot(nr, nz); bn.setXYZ(i, (x / rho) * nr / nl, (y / rho) * nr / nl, nz / nl);
  }
  const rs = r * 1.006, rc = r * 0.7; const zc = rs * ct - Math.sqrt(Math.max(0, rc * rc - (rs * st) ** 2));
  const shell = new THREE.SphereGeometry(rs, 48, 36); shell.rotateX(Math.PI / 2);
  const sp = shell.attributes.position, sn = shell.attributes.normal;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i); if (z / rs <= ct) continue;
    const rho = Math.hypot(x, y); const zN = zc + Math.sqrt(Math.max(0, rc * rc - rho * rho));
    sp.setZ(i, zN); const n = new THREE.Vector3(x, y, zN - zc).normalize(); sn.setXYZ(i, n.x, n.y, n.z);
  }
  return { ball, shell };
}

/* ---------------- hair ---------------- */

/**
 * Hair: each card shines along its strands, in two bands as real hair does: a pale one from the surface and a
 * broader one tinted by the hair's color from light that passes into the strand, shifted toward the tip.
 * Needs the strand direction as a 'hairDir' attribute.
 */
export function hairShading(mat) {
  // surface band, colored band, overall: the bands are narrow but bright, so overall they stay low (stronger, dark
  // hair turns silver under studio lights)
  const u = { uHairSpec: { value: new THREE.Vector3(0.16, 0.1, 0.12) } };
  mat.userData.hair = u;
  const direct = patch(C.lights_physical_pars_fragment, [
    ['void RE_Direct_Physical(', `uniform vec3 uHairSpec; varying vec3 vHairT; varying float vHairRnd; varying float vHairShine;
float charShadow = 1.0;
float strandSpec( vec3 T, vec3 H, float e ) { float th = dot( T, H ); return pow( sqrt( max( 0.0, 1.0 - th * th ) ), e ) * smoothstep( -1.0, 0.0, th ); }
void RE_Direct_Physical(`],
    ['vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = dotNL * directLight.color * charShadow;'],
    ['reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );',
      `vec3 T = normalize( vHairT ); vec3 Hh = normalize( directLight.direction + geometryViewDir );
	float jit = ( vHairRnd - 0.5 ) * 0.3;
	float s1 = strandSpec( normalize( T + geometryNormal * ( -0.1 + jit ) ), Hh, 90.0 );
	float s2 = strandSpec( normalize( T + geometryNormal * ( 0.18 + jit ) ), Hh, 22.0 );
	float facing = smoothstep( -0.25, 0.35, dot( geometryNormal, directLight.direction ) );
	vec3 tint = sqrt( max( material.diffuseColor, vec3( 0.0 ) ) );
	reflectedLight.directSpecular += directLight.color * charShadow * facing * ( s1 * uHairSpec.x + s2 * uHairSpec.y * tint ) * uHairSpec.z * vHairShine;`],
    ['reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
      'reflectedLight.directDiffuse += directLight.color * charShadow * clamp( mix( 0.12, 1.0, dot( geometryNormal, directLight.direction ) ), 0.0, 1.0 ) * BRDF_Lambert( material.diffuseColor );'],
  ]);
  if (!direct || !LIGHTS_BEGIN) return mat;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 hairDir; attribute vec3 strand; varying vec3 vHairT; varying float vHairRnd; varying float vHairShine;')
      .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
	vec3 hairT = hairDir;
	#ifdef USE_SKINNING
		hairT = ( skinMatrix * vec4( hairT, 0.0 ) ).xyz;
	#endif
	vHairT = normalize( mat3( modelViewMatrix ) * hairT ); vHairRnd = strand.y;
	vHairShine = strand.z > 1.5 && strand.z < 3.5 ? 0.12 : ( 0.45 + 0.55 * smoothstep( 0.0, 0.35, strand.x ) );`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', direct)
      .replace('#include <lights_fragment_begin>', LIGHTS_BEGIN);
  };
  mat.customProgramCacheKey = () => 'char-hair-1';
  return mat;
}
