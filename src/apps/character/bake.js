// Enterprise Character: paints the character's textures on the graphics card. The body is drawn flat in its
// texture layout and every texel works out its color from where it sits on the body: skin tone and its
// natural variation, redness, freckles, moles, wrinkles and pores, lips, nails, makeup, eyebrows, stubble,
// hair on the scalp, scars, and for animals their fur pattern. A second pass writes surface height (for fine
// bumps) and roughness. Painting takes milliseconds, so color sliders update live.
import * as THREE from 'three';

const MAX_SCARS = 16;
export const SCAR_TYPES = [['cut', 'Cut'], ['stitched', 'Stitched cut'], ['burn', 'Burn'], ['claw', 'Claw marks'], ['puncture', 'Puncture']];

const NOISE = /* glsl */`
float hash3(vec3 p) { p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
// distance to the nearest of a scatter of points, and that point's own random number
vec2 cellN(vec3 p) {
  vec3 i = floor(p), f = fract(p); float d = 8.0, id = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z)); vec3 o = vec3(hash3(i + g), hash3(i + g + 31.7), hash3(i + g + 77.3));
    vec3 r = g + o - f; float dd = dot(r, r); if (dd < d) { d = dd; id = hash3(i + g + 5.1); }
  }
  return vec2(sqrt(d), id);
}
float fall(float a, float b, float x) { return 1.0 - smoothstep(a, b, x); }
float blob(vec3 p, vec3 c, float r) { vec3 d = p - c; return exp(-dot(d, d) / (r * r)); }
float segDist(vec3 p, vec3 a, vec3 b) { vec3 ab = b - a; float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0); return length(p - a - ab * t); }
`;

const VERT = /* glsl */`
attribute vec4 slots; attribute vec3 coordsA; attribute vec3 coordsB; attribute float ao;
varying vec3 vP; varying vec3 vN; varying vec4 vS; varying vec3 vCA; varying vec3 vCB; varying float vAO;
void main() { vP = position; vN = normal; vS = slots; vCA = coordsA; vCB = coordsB; vAO = ao; gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); gl_PointSize = 2.0; }
`;

// scars, shared by the skin and the fur painters (both declare the scar uniforms and uSkin)
const SCAR_GLSL = /* glsl */`
// a scar's shape at local (u along, v across): returns coverage and a stitch mark
float cutShape(float u, float v, float L, float W, float seed) {
  float jag = (vnoise(vec3(u * 260.0, seed * 7.0, 0.5)) - 0.5) * W * 0.9;
  float w = W * (1.0 - 0.75 * smoothstep(L * 0.55, L, abs(u)));
  float s = length(vec2(max(abs(u) - L, 0.0), v - jag));
  return 1.0 - smoothstep(w * 0.35, w, s);
}
float scarCover = 0.0; // how much of this spot is scar (the fur painter leaves it bare)
void scars(vec3 P, inout vec3 col, inout float hgt, inout float rough) {
  for (int i = 0; i < ${MAX_SCARS}; i++) {
    if (i >= uScarCount) break;
    vec3 d = P - uScarP[i]; float w = dot(d, uScarN[i]); vec4 A = uScarA[i];
    if (abs(w) > 0.012 + A.x * 0.3) continue;
    vec3 T = uScarT[i]; vec3 B = normalize(cross(uScarN[i], T));
    float u = dot(d, T), v = dot(d, B); float L = A.x * 0.5, W = A.y; float k = uScarK[i]; float seed = float(i) + 1.0;
    float m = 0.0, stitch = 0.0;
    if (k < 0.5) m = cutShape(u, v, L, W, seed);
    else if (k < 1.5) {
      m = cutShape(u, v, L, W * 0.8, seed);
      float f = abs(fract(u / 0.0065) - 0.5); float inL = step(abs(u), L * 0.92);
      stitch = inL * (1.0 - smoothstep(0.06, 0.12, f)) * (1.0 - smoothstep(W * 2.2, W * 2.8, abs(v)));
      float dots = inL * (1.0 - smoothstep(0.0, W * 0.6, length(vec2((fract(u / 0.0065) - 0.5) * 0.0065, abs(v) - W * 2.6))));
      stitch = max(stitch * 0.6, dots);
    } else if (k < 2.5) {
      float r = length(vec2(u / max(L, 1e-4), v / max(W * 5.0, 1e-4))) + (fbm(P * 90.0 + seed) - 0.5) * 0.7;
      m = 1.0 - smoothstep(0.65, 1.0, r);
    } else if (k < 3.5) {
      for (int j = -1; j <= 1; j++) m = max(m, cutShape(u + float(j) * L * 0.12, v - float(j) * W * 3.2, L * (1.0 - 0.15 * abs(float(j))), W, seed + float(j) * 3.0));
    } else {
      float r = length(vec2(u, v)) / max(W * 1.6, 1e-4); m = 1.0 - smoothstep(0.5, 1.0, r);
      float r2 = length(vec2(u - L * 0.5, v)) / max(W * 1.2, 1e-4); m = max(m, (1.0 - smoothstep(0.5, 1.0, r2)) * step(0.3, L));
    }
    if (m <= 0.001 && stitch <= 0.001) continue;
    scarCover = max(scarCover, m);
    float age = A.z;
    float lum = dot(uSkin, vec3(0.3, 0.55, 0.15));
    vec3 fresh = mix(vec3(0.55, 0.08, 0.1), vec3(0.42, 0.12, 0.16), fbm(P * 140.0 + seed));
    vec3 old = mix(uSkin * vec3(1.18, 1.05, 1.06) + 0.04, uSkin * vec3(0.72, 0.6, 0.58), k > 1.5 && k < 2.5 ? 0.35 : 0.0);
    if (k > 1.5 && k < 2.5) old = mix(old, mix(uSkin * vec3(1.25, 1.0, 1.0), uSkin * vec3(0.7, 0.55, 0.5), fbm(P * 60.0 + seed)), 0.6);
    vec3 sc = mix(fresh, old, age);
    col = mix(col, sc, m * mix(0.85, 0.7, age));
    col = mix(col, mix(vec3(0.12, 0.03, 0.03), uSkin * 0.85, age), stitch * 0.85);
    float bump = A.w * 0.0009 * (k > 1.5 && k < 2.5 ? (0.6 + 0.8 * fbm(P * 120.0)) : 1.0);
    hgt += m * bump - stitch * 0.00025 * (1.0 - age * 0.6);
    rough -= m * mix(0.2, 0.1, age);
  }
}
`;

const SKIN_FRAG = /* glsl */`
precision highp float;
varying vec3 vP; varying vec3 vN; varying vec4 vS; varying vec3 vCA; varying vec3 vCB; varying float vAO;
uniform float uMode;
uniform vec3 uSkin; uniform float uRed, uFreckles, uMoles, uWrinkles, uAgeSpots, uShine, uPores, uBlush, uAge, uFem;
uniform vec3 uLip; uniform float uLipAuto; uniform vec3 uLipstickC; uniform float uLipstick;
uniform vec3 uShadowC; uniform float uShadow, uLiner;
uniform vec3 uHairC, uBrowC, uBeardC; uniform float uScalp, uScalpDens, uBeardStyle, uBeardDens, uBrowThick, uBrowArch;
uniform vec3 uPart; // the hair's part: x from the head's middle, where it starts (z from the middle), 1 if there is one
uniform float uH, uh, uEyeRad, uMouthW, uHeadR, uHairFront, uRecede, uLidR;
uniform vec3 uO, uEyeL, uEyeR, uMouth, uNose, uChin, uBrowL, uBrowR, uCheekL, uCheekR, uHeadC, uEarL, uEarR, uJawL, uJawR, uNeckB; uniform vec3 uAnkL, uAnkR;
uniform float uHeadY, uShoulderY, uChestY, uHipY;
uniform vec3 uShoe; uniform float uShoeKind; uniform vec3 uHorn; uniform vec3 uTusk; uniform float uSocks, uSockTop; uniform vec3 uSockC;
uniform int uScarCount; uniform vec3 uScarP[${MAX_SCARS}]; uniform vec3 uScarN[${MAX_SCARS}]; uniform vec3 uScarT[${MAX_SCARS}]; uniform vec4 uScarA[${MAX_SCARS}]; uniform float uScarK[${MAX_SCARS}];
${NOISE}
const float HL_AZ[11] = float[11](0.0, 30.0, 55.0, 70.0, 80.0, 90.0, 100.0, 115.0, 140.0, 165.0, 180.0);
const float HL_EL[11] = float[11](30.0, 28.0, 18.0, -20.0, -25.0, -8.0, -10.0, -32.0, -50.0, -54.0, -54.0);
float hairlineAt(float az) {
  float a = min(180.0, abs(az)); float el = HL_EL[10];
  for (int i = 1; i < 11; i++) { if (a <= HL_AZ[i]) { float t = (a - HL_AZ[i - 1]) / (HL_AZ[i] - HL_AZ[i - 1]); el = mix(HL_EL[i - 1], HL_EL[i], t); break; } }
  float wFront = 1.0 - smoothstep(55.0, 75.0, a);
  float z = (a - 45.0) / 18.0;
  return el + (uHairFront - 30.0) * wFront + max(0.0, uRecede) * 14.0 * exp(-z * z);
}
${SCAR_GLSL}
float lt(float x, float e, float w) { return 1.0 - smoothstep(e - w, e + w, x); } // x below e, with a soft edge
float gt(float x, float e, float w) { return smoothstep(e - w, e + w, x); } // x above e, with a soft edge
void main() {
  vec3 P = vP; vec3 N = normalize(vN); float h = uh;
  vec3 col = uSkin; float hgt = 0.0; float rough = clamp(0.62 - uShine * 0.36, 0.18, 0.85);
  vec3 q = (P - uO) / h; // head units from between the eyes
  float onHead = step(uNeckB.y - 0.02 * uH, P.y);
  // natural variation and undertone
  float mott = fbm(P * 22.0); col *= 0.94 + 0.12 * mott;
  col *= mix(vec3(1.0), vec3(1.02, 0.97, 0.95), smoothstep(0.4, 0.7, vnoise(P * 6.0)));
  // redness where blood shows: cheeks, nose, ears, lips' edge, knuckles, knees and elbows
  float red = 0.8 * (blob(P, uCheekL, 0.07 * h) + blob(P, uCheekR, 0.07 * h)) + 0.9 * blob(P, uNose, 0.05 * h) + 0.6 * (blob(P, uEarL, 0.09 * h) + blob(P, uEarR, 0.09 * h));
  red += 0.3 * blob(P, uChin, 0.06 * h) + 0.35 * blob(P, uMouth, 0.07 * h);
  float arm = vCA.x, leg = vCA.y;
  red += 0.45 * smoothstep(1.85, 2.1, arm) + 0.25 * step(0.01, arm) * blob(vec3(arm, 0.0, 0.0), vec3(1.0, 0.0, 0.0), 0.12) + 0.3 * step(0.01, leg) * blob(vec3(leg, 0.0, 0.0), vec3(1.0, 0.0, 0.0), 0.1);
  col = mix(col, col * vec3(1.06, 0.8, 0.78), clamp(uRed * red * 1.15, 0.0, 0.8));
  // the face's colour zones: a slightly golden forehead, a cooler mouth and jaw (in men the beard under the
  // skin shows even when clean-shaven, more with dark hair) and thin, darker skin round the eyes
  if (onHead > 0.5) {
    col *= mix(vec3(1.0), vec3(1.01, 0.995, 0.955), smoothstep(0.05, 0.2, q.y));
    float lowFace = (1.0 - smoothstep(-0.32, -0.2, q.y)) * smoothstep(-0.62, -0.5, q.y) * step(0.0, N.z + 0.4);
    float beardTone = (1.0 - uFem) * clamp(1.2 - dot(uHairC, vec3(0.6)), 0.2, 1.0);
    col *= mix(vec3(1.0), vec3(0.93, 0.95, 0.985), lowFace * beardTone * 0.8);
  }
  // palms and soles are lighter
  float palm = smoothstep(2.05, 2.25, arm) * smoothstep(0.1, 0.6, -N.y + abs(N.x) * 0.3);
  col = mix(col, mix(col, vec3(0.75, 0.55, 0.45) * 0.9 + col * 0.4, 0.5), palm * fall(0.05, 0.35, dot(uSkin, vec3(0.33))));
  // around the eyes a little darker, under the brows
  float orb = blob(P, uEyeL + vec3(0.0, -0.02 * h, 0.0), 0.06 * h) + blob(P, uEyeR + vec3(0.0, -0.02 * h, 0.0), 0.06 * h);
  col *= mix(vec3(1.0), vec3(0.88, 0.85, 0.88), orb * (0.45 + 0.55 * smoothstep(30.0, 70.0, uAge)));
  // freckles: nose, cheeks, shoulders and arms
  float frZone = clamp(1.3 * (blob(P, uNose + vec3(0.0, 0.02 * h, -0.02 * h), 0.13 * h) + 0.6 * (blob(P, uCheekL, 0.08 * h) + blob(P, uCheekR, 0.08 * h))) + 0.6 * smoothstep(uChestY, uShoulderY, P.y) * (1.0 - onHead) + 0.4 * step(0.01, arm) * fall(0.4, 1.6, arm), 0.0, 1.0);
  vec2 fc = cellN(P * 260.0);
  float fr = (1.0 - smoothstep(0.12, 0.32, fc.x)) * step(fc.y, uFreckles * frZone * 0.9);
  col = mix(col, col * vec3(0.78, 0.62, 0.5), fr * (0.35 + 0.35 * fc.y));
  // moles
  vec2 mc = cellN(P * 34.0); float mole = (1.0 - smoothstep(0.035, 0.075, mc.x)) * step(mc.y, uMoles * 0.07);
  mole *= 1.0 - onHead * step(abs(q.x), 0.13) * step(-0.5, q.y) * step(q.y, 0.35); // not in the middle of the face
  col = mix(col, col * vec3(0.42, 0.3, 0.24), mole * 0.85); hgt += mole * 0.00012;
  // age spots on the face, hands and forearms
  float aged = smoothstep(40.0, 85.0, uAge);
  vec2 ac = cellN(P * 55.0); float asz = clamp(onHead + smoothstep(1.2, 2.2, arm), 0.0, 1.0);
  float aspot = (1.0 - smoothstep(0.12, 0.3, ac.x + (vnoise(P * 400.0) - 0.5) * 0.08)) * step(ac.y, uAgeSpots * 0.22 * asz * (0.3 + aged));
  col = mix(col, col * vec3(0.78, 0.66, 0.55), aspot * 0.6);
  // wrinkles: forehead, crow's feet, smile lines, under the eyes, neck
  float wr = clamp(smoothstep(26.0, 82.0, uAge) * 1.1 + uWrinkles * 0.5, 0.0, 1.6);
  if (wr > 0.01 && onHead > 0.5) {
    float fh = step(abs(q.x), 0.24) * smoothstep(0.1, 0.14, q.y) * (1.0 - smoothstep(0.28, 0.34, q.y)) * step(0.0, N.z);
    // three or four uneven lines across the forehead, each broken into lengths and fading at the ends
    float ph = q.y * 36.0 + (vnoise(P * 16.0) - 0.5) * 3.2; float row = floor(ph / 3.14159);
    float broken = smoothstep(0.3, 0.6, vnoise(vec3(q.x * 7.0, row * 1.7, 3.0)));
    float lines = pow(abs(sin(ph)), 7.0) * fall(0.1, 0.24, abs(q.x)) * broken * (0.6 + 0.6 * vnoise(vec3(q.x * 3.0, row, 9.0)));
    hgt -= fh * lines * wr * 0.0003;
    for (int s = 0; s < 2; s++) {
      float sg = s == 0 ? 1.0 : -1.0; vec3 E = s == 0 ? uEyeL : uEyeR;
      vec3 corner = E + vec3(sg * uEyeRad * 1.25, 0.0, -0.01 * h);
      vec3 dd = P - corner; float r = length(dd.xy);
      float ang = atan(dd.y, dd.x * sg);
      float crow = step(0.0, dd.x * sg + 0.004 * h) * (1.0 - smoothstep(0.03 * h, 0.065 * h, r)) * smoothstep(0.004 * h, 0.012 * h, r);
      hgt -= crow * pow(abs(sin(ang * 9.0 + vnoise(P * 50.0) * 2.0)), 8.0) * wr * 0.0003;
      // smile line from the side of the nose to the corner of the mouth
      vec3 a = uNose + vec3(sg * 0.05 * h, -0.02 * h, -0.045 * h), b = uMouth + vec3(sg * (uMouthW * 0.62 + 0.012 * h), -0.035 * h, -0.03 * h);
      float sd = segDist(P, a, b);
      hgt -= (1.0 - smoothstep(0.0, 0.009 * h, sd)) * wr * 0.0006; col *= 1.0 - (1.0 - smoothstep(0.0, 0.006 * h, sd)) * wr * 0.05;
      // under-eye crease
      vec3 ue = E + vec3(sg * 0.004 * h, -uEyeRad * 1.55, 0.0);
      float uec = (1.0 - smoothstep(0.0, 0.004 * h, abs(length((P - ue).xy * vec2(0.7, 1.6)) - 0.032 * h))) * step(P.y, E.y - uEyeRad * 0.9);
      hgt -= uec * wr * 0.00025;
    }
  }
  if (wr > 0.01 && P.y < uNeckB.y + 0.05 * uH && P.y > uNeckB.y - 0.01 * uH && onHead < 0.5 + 1.0) {
    float neck = smoothstep(uNeckB.y - 0.01 * uH, uNeckB.y + 0.005 * uH, P.y) * (1.0 - smoothstep(uJawL.y - 0.01 * uH, uJawL.y, P.y));
    // a few soft rings around the neck, not even stripes
    float nph = P.y / h * 28.0 + vnoise(P * 14.0) * 2.0;
    hgt -= neck * pow(abs(sin(nph)), 6.0) * smoothstep(0.3, 0.6, vnoise(vec3(P.x * 25.0, floor(nph / 3.14159), 5.0))) * wr * 0.0002;
  }
  // pores and fine skin texture (strongest on the nose and cheeks)
  float poreZone = 0.35 + 0.9 * clamp(blob(P, uNose, 0.07 * h) + blob(P, uCheekL, 0.08 * h) + blob(P, uCheekR, 0.08 * h), 0.0, 1.0) * onHead;
  vec2 pc = cellN(P * 1500.0);
  float pore = 1.0 - smoothstep(0.0, 0.32, pc.x);
  hgt -= pore * uPores * poreZone * 0.00007;
  hgt += (vnoise(P * 700.0) - 0.5) * uPores * 0.00003;
  col *= 1.0 - pore * uPores * poreZone * 0.03;
  // T-zone shine
  rough -= 0.06 * onHead * clamp(blob(P, uNose, 0.06 * h) + smoothstep(0.08, 0.2, q.y) * step(abs(q.x), 0.18), 0.0, 1.0);
  // scalp: hair color where hair grows, so no skin shows between strands (and a buzz cut is all paint)
  if (uScalp > 0.0 && onHead > 0.5) {
    vec3 dh = P - uHeadC; float az = degrees(atan(dh.x, dh.z)); float el = degrees(asin(clamp(dh.y / max(length(dh), 1e-5), -1.0, 1.0)));
    float edge = smoothstep(-1.0, 5.0, el - hairlineAt(az)) * step(length(dh), uHeadR * 1.8);
    float dots = 0.75 + 0.25 * step(0.5, vnoise(P * 2600.0));
    // (a buzz cut is only this paint, so it shows the skin between the hairs; under longer hair the scalp is
    // nearly hidden)
    float k = uScalp > 0.95 ? edge * (0.8 + 0.15 * uScalpDens) : edge * uScalp * uScalpDens * dots;
    // under a full head of hair the scalp is in the hair's shadow, so gaps between strands read as darker hair
    col = mix(col, uHairC * (uScalp > 0.95 ? 0.42 : 0.85), clamp(k, 0.0, 1.0));
    rough = mix(rough, uScalp > 0.95 ? 0.9 : 0.7, edge * uScalp * (uScalp > 0.95 ? 1.0 : 0.5));
    // the part: a thin line of scalp, a little paler than the skin's own color where it meets the hair
    if (uPart.z > 0.5 && dh.y > 0.0) {
      float pl = (1.0 - smoothstep(0.0007, 0.0017, abs(dh.x - uPart.x))) * smoothstep(uPart.y - 0.004, uPart.y + 0.004, dh.z) * edge;
      col = mix(col, uSkin * 0.92, pl * 0.9); rough = mix(rough, 0.6, pl);
    }
  }
  // facial hair: stubble, or a shadow under a beard
  if (uBeardStyle > 0.5 && onHead > 0.5) {
    float mY = (uMouth.y - uO.y) / h, nY = (uNose.y - uO.y) / h, cY = (uChin.y - uO.y) / h, jY = ((uJawL.y + uJawR.y) * 0.5 - uO.y) / h, eZ = (uEarL.z - uO.z) / h;
    float ax = abs(q.x); float mw = uMouthW / h;
    // every edge is soft: real facial hair thins out over a few millimetres
    float lips = lt(abs(q.y - mY), 0.028, 0.006) * lt(ax, mw * 0.55, 0.01) * gt(q.z, -0.05, 0.02);
    float must = gt(q.y, mY + 0.018, 0.006) * lt(q.y, nY - 0.022, 0.008) * lt(ax, mw * 0.62 + 0.01, 0.012) * gt(q.z, -0.02, 0.02);
    float chin = lt(q.y, mY - 0.032, 0.008) * gt(q.y, cY - 0.08, 0.02) * lt(ax, 0.11, 0.015) * gt(q.z, -0.08, 0.03);
    // the cheek line runs from the sideburn down toward the corner of the mouth
    float cheekLine = mix(mY + 0.03, -0.07, smoothstep(0.06, 0.26, ax));
    float jaw = lt(q.y, cheekLine, 0.04) * gt(q.z, eZ + 0.035, 0.035) * gt(q.y, jY - 0.1, 0.035);
    // under the jaw it stops along a curve from below the ear to the top of the throat
    float neckLine = mix(cY - 0.12, jY - 0.04, smoothstep(0.0, 0.2, ax));
    float neck = lt(q.y, jY + 0.01, 0.035) * gt(q.y, neckLine, 0.045) * gt(q.z, eZ + 0.05, 0.035);
    float strap = lt(abs(q.y - mix(jY - 0.02, cY - 0.03, 1.0 - min(1.0, ax / 0.22))), 0.03, 0.008) * gt(q.z, eZ + 0.03, 0.015);
    int st = int(uBeardStyle + 0.5); float zone = 0.0;
    if (st == 1) zone = max(max(must, chin), max(jaw, neck * 0.7));
    else if (st == 2) zone = must;
    else if (st == 3) zone = max(must, chin * lt(ax, 0.075, 0.01));
    else if (st == 4) zone = max(must, max(chin, jaw));
    else if (st == 5) zone = max(max(must, chin), max(jaw, neck));
    else if (st == 6) zone = max(strap, chin * lt(q.y, cY + 0.01, 0.01));
    zone *= 1.0 - lips;
    // hair thins out unevenly at the edges and grows in patches, so no edge reads as a painted line
    zone = clamp(zone * (0.72 + 0.56 * vnoise(P * 160.0)), 0.0, 1.0); zone *= zone * (3.0 - 2.0 * zone);
    // stubble reads as a soft shadow (dark hairs under the skin look blue-grey through it) with the cut hairs as
    // sparse dark dots on it; most of the skin between them shows. (Dots over most of the zone left the gaps as
    // pale specks.) Under a beard the shadow is fuller
    float stub = smoothstep(0.74 - 0.12 * uBeardDens, 0.8 - 0.12 * uBeardDens, vnoise(P * 1500.0));
    vec3 shade = mix(uBeardC * 0.6, vec3(0.1, 0.11, 0.13), 0.3 * (1.0 - smoothstep(0.1, 0.3, dot(uBeardC, vec3(0.33)))));
    float k = zone * (st == 1 ? 0.2 + 0.3 * stub : 0.45 + 0.25 * stub) * uBeardDens;
    col = mix(col, shade, clamp(k, 0.0, 0.8));
  }
  // eyebrows (painted under the hairs)
  if (uBrowThick > 0.02 && onHead > 0.5) {
    for (int s = 0; s < 2; s++) {
      float sg = s == 0 ? 1.0 : -1.0; vec3 E = s == 0 ? uEyeL : uEyeR; vec3 B = s == 0 ? uBrowL : uBrowR;
      // the same line as the brow hairs (hair.js: BROW_T0, BROW_TL, browArchY)
      float t = (sg * (P.x - E.x) / h + 0.065) / 0.175; float tc = clamp(t, 0.0, 1.0);
      float yc = B.y + (sin(3.14159 * pow(tc, 1.5)) * (0.012 + 0.01 * uBrowArch) - 0.013 * tc - 0.004) * h;
      // a brow is a band about 6-8 mm tall at its inner end, narrowing along the tail
      float th = 0.0125 * h * (0.5 + uBrowThick) * (1.0 - 0.6 * clamp(t, 0.0, 1.0));
      float inside = (1.0 - smoothstep(th * 0.6, th, abs(P.y - yc))) * smoothstep(-0.08, 0.05, t) * (1.0 - smoothstep(0.92, 1.05, t)) * step(E.z - 0.02 * h, P.z);
      float strokes = 0.55 + 0.45 * vnoise(vec3((P.x - E.x) * 900.0 * sg + (P.y - yc) * 300.0, (P.y - yc) * 2500.0, float(s)));
      // brow hairs are sparse: the skin shows between them, so the band is a tint, not solid paint
      col = mix(col, uBrowC * 0.85, clamp(inside * strokes * (0.3 + 0.35 * uBrowThick) * (0.55 + 0.45 * smoothstep(0.0, 0.25, t)), 0.0, 0.7));
    }
  }
  // makeup
  if (onHead > 0.5) {
    for (int s = 0; s < 2; s++) {
      vec3 E = s == 0 ? uEyeL : uEyeR; vec3 dE = P - E; float r = length(dE);
      float upper = smoothstep(-0.2 * uEyeRad, 0.25 * uEyeRad, dE.y);
      float liner = (1.0 - smoothstep(0.0, 0.18 * uEyeRad, abs(r - uLidR * 1.05))) * upper * step(E.z, P.z);
      col = mix(col, vec3(0.02), clamp(liner * uLiner * 1.2, 0.0, 0.95));
      float shadow = blob(P, E + vec3(0.0, 0.035 * h, 0.012 * h), 0.055 * h) * smoothstep(0.0, 0.5 * uEyeRad, dE.y);
      col = mix(col, uShadowC, clamp(shadow * uShadow * 0.75, 0.0, 0.8));
    }
    float bl = blob(P, uCheekL + vec3(0.01 * h, 0.01 * h, 0.0), 0.06 * h) + blob(P, uCheekR + vec3(-0.01 * h, 0.01 * h, 0.0), 0.06 * h);
    col = mix(col, col * vec3(1.15, 0.72, 0.72), clamp(bl * uBlush * 0.55, 0.0, 0.6));
  }
  // lips, nails and tusks, inside the mouth and nose, shoes and horns
  // lips are darker and redder than the skin round them (blood shows through their thin skin)
  // (rose rather than a darker orange: on light skin the red of the blood shows; darker skin keeps more of its brown)
  float lipT = smoothstep(0.03, 0.3, dot(uSkin, vec3(0.33)));
  vec3 lipAuto = uSkin * mix(vec3(0.85, 0.7, 0.7), vec3(0.66, 0.36, 0.36), lipT);
  lipAuto.b = max(lipAuto.b, lipAuto.g * mix(0.9, 1.0, lipT));
  // a little darker where the lips meet, and a fine paler rim just outside their edge
  lipAuto *= 1.0 - 0.22 * smoothstep(0.0, 0.35, vS.z);
  col *= 1.0 + 0.045 * smoothstep(0.02, 0.15, vS.x) * (1.0 - smoothstep(0.3, 0.6, vS.x));
  vec3 lip = mix(uLip, lipAuto, uLipAuto);
  lip = mix(lip, uLipstickC, uLipstick);
  lip *= 0.95 + 0.1 * fbm(P * 300.0);
  float lipLines = pow(abs(sin(P.x / h * 260.0 + vnoise(P * 200.0) * 3.0)), 6.0);
  col = mix(col, lip, vS.x); hgt -= vS.x * lipLines * 0.00006; rough = mix(rough, mix(0.46, 0.24, uLipstick), vS.x);
  float nearMouth = blob(P, uMouth, 0.12 * h);
  vec3 nail = mix(uSkin, vec3(0.86, 0.66, 0.62), 0.55) * (0.95 + 0.1 * vnoise(P * 800.0));
  col = mix(col, mix(nail, uTusk, step(0.3, nearMouth)), vS.y); rough = mix(rough, 0.28, vS.y);
  float nearEye = max(blob(P, uEyeL, uEyeRad * 1.7), blob(P, uEyeR, uEyeRad * 1.7));
  vec3 inner = mix(vec3(0.07, 0.015, 0.02), vec3(0.6, 0.28, 0.27) * uSkin * 1.6, step(0.4, nearEye));
  inner = mix(inner, uSkin * vec3(0.3, 0.17, 0.15), smoothstep(0.2, 0.5, blob(P, uNose, 0.09 * h)) * (1.0 - step(0.4, nearEye))); // inside the nostrils: dark skin, not the mouth's red
  float inW = smoothstep(0.3, 0.75, vS.z); // kept to the opening itself, not the skin around it
  // the eye's inner corner is wet; the line between closed lips and the nostrils are shaded crevices: glossy there,
  // they caught the sky and showed as a grey-blue slit
  float wetIn = step(0.4, nearEye);
  col = mix(col, inner, inW); rough = mix(rough, mix(0.7, 0.25, wetIn), inW);
  float crevice = 1.0 - 0.75 * inW * (1.0 - wetIn);
  float soleTop = uShoeKind < 0.5 ? 0.018 * uH : uShoeKind < 1.5 ? 0.02 * uH : 0.012 * uH;
  vec3 sole = uShoeKind < 0.5 ? vec3(0.9) : uShoeKind < 1.5 ? vec3(0.06, 0.045, 0.035) : vec3(0.08, 0.05, 0.035);
  // the shoe's details, measured from its ankle in heights of the person (across, outward +; forward; up)
  vec3 shA = P.x > 0.0 ? uAnkL : uAnkR; float shS = P.x > 0.0 ? 1.0 : -1.0;
  float shX = (P.x - shA.x) * shS / uH, shZ = (P.z - shA.z) / uH, shY = P.y / uH, shT = soleTop / uH;
  vec3 upperC = uShoe * (0.93 + 0.1 * vnoise(P * 300.0)); float shoeRough = uShoeKind > 1.5 ? 0.35 : 0.62;
  // stitched seams: just above the sole all the way round, and across the toe cap
  float seam = (1.0 - smoothstep(0.0005, 0.001, abs(shY - shT - 0.0065))) + (1.0 - smoothstep(0.0005, 0.001, abs(shZ - 0.083 + 16.0 * shX * shX))) * step(shT, shY);
  seam = clamp(seam, 0.0, 1.0) * step(P.y, 0.08 * uH);
  if (uShoeKind < 0.5) {
    // a sneaker's lace opening over the instep: a darker tongue under criss-crossed laces, eyelets along its edges
    float lx = abs(shX + 0.0008);
    float panel = (1.0 - smoothstep(0.0085, 0.0105, lx)) * smoothstep(-0.002, 0.004, shZ) * (1.0 - smoothstep(0.052, 0.058, shZ)) * smoothstep(0.45, 0.7, vN.y);
    float u1 = fract((shZ + shX * 0.55) / 0.0072) - 0.5, u2 = fract((shZ - shX * 0.55) / 0.0072) - 0.5;
    float lace = max(1.0 - smoothstep(0.14, 0.24, abs(u1)), 1.0 - smoothstep(0.14, 0.24, abs(u2))) * (1.0 - smoothstep(0.0075, 0.0088, lx)) * panel;
    float eyelet = (1.0 - smoothstep(0.0008, 0.0012, length(vec2(lx - 0.0094, (fract(shZ / 0.0072) - 0.5) * 0.0072)))) * panel;
    upperC = mix(upperC, upperC * 0.8, panel);
    upperC = mix(upperC, mix(uShoe, vec3(0.92), 0.6), lace);
    upperC = mix(upperC, upperC * 0.3, eyelet);
    shoeRough = mix(shoeRough, 0.85, lace); hgt += lace * 0.00008 * vS.w;
    // grey rubber under the white midsole, and a groove along the sole's side
    sole = mix(sole, vec3(0.42, 0.42, 0.43), 1.0 - smoothstep(0.0022, 0.0028, shY));
    sole *= 1.0 - 0.25 * (1.0 - smoothstep(0.0004, 0.0008, abs(shY - shT * 0.55)));
  }
  upperC *= 1.0 - 0.35 * seam; hgt -= seam * 0.00004 * vS.w;
  shoeRough = mix(shoeRough, 0.55, step(shY, shT));
  vec3 shoe = mix(upperC, sole, step(shY, shT));
  // socks: ribbed knit up to a cuff a little above the ankle bones (the shoe is laid over them below)
  if (uSocks > 0.5) {
    float sock = 1.0 - smoothstep(uSockTop - 0.0008, uSockTop + 0.0008, P.y);
    float around = atan(P.z - shA.z, (P.x - shA.x) * shS);
    float rib = 0.5 + 0.5 * sin(around * 46.0); float cuff = smoothstep(uSockTop - 0.016 * uH, uSockTop - 0.014 * uH, P.y);
    vec3 sockC = uSockC * (0.9 + 0.1 * rib) * (0.95 + 0.08 * vnoise(P * 900.0)) * (1.0 - 0.06 * cuff);
    col = mix(col, sockC, sock); rough = mix(rough, 0.92, sock);
    hgt += sock * (rib * 0.00006 + cuff * 0.00004) * (1.0 - vS.w);
  }
  float horn = step(uNeckB.y, P.y);
  vec3 hornC = uHorn * (0.85 + 0.25 * pow(abs(sin(length(P - uHeadC) * 420.0)), 3.0)) * (0.9 + 0.2 * fbm(P * 90.0));
  col = mix(col, mix(shoe, hornC, horn), vS.w);
  rough = mix(rough, mix(shoeRough, 0.45, horn), vS.w);
  hgt += vS.w * horn * 0.0003 * pow(abs(sin(length(P - uHeadC) * 420.0)), 3.0);
  scars(P, col, hgt, rough);
  // deep creases catch less light of every kind, so the paint itself darkens a little there too
  col *= mix(1.0, vAO, 0.3);
  if (uMode < 0.5) gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  else gl_FragColor = vec4(vAO * crevice, clamp(rough, 0.05, 1.0), clamp(0.5 + hgt * 200.0, 0.0, 1.0), 1.0); // occlusion, roughness, height
}
`;

// clothes: a pattern laid out over the body (so it continues across seams), the cloth's own weave and a
// few sewn details (jean seams and pockets, shirt buttons)
const CLOTH_FRAG = /* glsl */`
precision highp float;
varying vec3 vP; varying vec3 vN; varying vec4 vS; varying vec3 vCA; varying vec3 vCB; varying float vAO;
uniform float uMode, uPattern, uFabric, uGarment, uH, uHipY, uWaistY, uChestY, uKneeY, uAnkY; uniform vec3 uC1, uC2, uNeckB;
${NOISE}
void main() {
  vec3 P = vP; vec3 N = normalize(vN); vec3 col = uC1; float hgt = 0.0; float rough = 0.82;
  float around = atan(P.x, P.z - uNeckB.z * 0.3) * 0.16;
  int pat = int(uPattern + 0.5);
  if (pat == 1) col = mix(uC1, uC2, step(0.5, fract(P.y / 0.032)));
  else if (pat == 2) { float a = step(0.5, fract(P.y / 0.045)), b = step(0.5, fract(around / 0.045)); col = mix(uC1, uC2, abs(a - b) * 0.85 + a * b * 0.15); }
  else if (pat == 3) { vec2 g = fract(vec2(around, P.y) / 0.028) - 0.5; col = mix(uC1, uC2, 1.0 - smoothstep(0.16, 0.22, length(g))); }
  else if (pat == 4) { float n1 = fbm(P * 7.0), n2 = fbm(P * 7.0 + 31.0); col = mix(uC1, uC2, step(0.52, n1)); col = mix(col, uC1 * 0.45, step(0.58, n2)); }
  int fab = int(uFabric + 0.5);
  if (fab == 0) { hgt += (vnoise(vec3(P.x * 1400.0, P.y * 700.0, P.z * 1400.0)) - 0.5) * 0.00008; rough = 0.86; col *= 0.96 + 0.06 * vnoise(P * 180.0); }
  else if (fab == 1) { hgt += (sin((P.x + P.z) * 2600.0) * sin(P.y * 2600.0)) * 0.00002; rough = 0.72; col *= 0.97 + 0.05 * vnoise(P * 150.0); }
  else if (fab == 2) {
    float tw = sin((P.y * 1.0 + (P.x + P.z) * 0.6) * 2200.0); hgt += tw * 0.00003; rough = 0.82;
    float fade = smoothstep(0.45, 0.8, fbm(P * vec3(10.0, 3.0, 10.0))) * step(0.0, N.z);
    col = mix(col, col * 1.6 + 0.05, fade * 0.35); col *= 0.9 + 0.15 * vnoise(vec3(P.x * 900.0, P.y * 90.0, P.z * 900.0));
    // seams down the outsides of the legs: a fine ridge of folded cloth, a little darker, worn paler along its
    // edges (a bright dashed band read as a racing stripe)
    float legs = step(P.y, uHipY + 0.05 * uH) * step(0.5, abs(N.x));
    float seamLine = 1.0 - smoothstep(0.01, 0.025, abs(N.z));
    float wear = (1.0 - smoothstep(0.03, 0.07, abs(N.z))) * (1.0 - seamLine) * (0.5 + 0.5 * vnoise(P * vec3(300.0, 40.0, 300.0)));
    col = mix(col, col * 0.78, seamLine * legs); col *= 1.0 + 0.12 * wear * legs; hgt += seamLine * legs * 0.0001;
    float band = smoothstep(uHipY + 0.06 * uH, uHipY + 0.064 * uH, P.y);
    col = mix(col, col * 0.85, band); col = mix(col, vec3(0.75, 0.48, 0.16), band * (1.0 - smoothstep(0.0, 0.0012, abs(P.y - uHipY - 0.068 * uH))) * step(0.5, fract(around * 300.0)));
    // back pockets
    for (int s = 0; s < 2; s++) {
      float sg = s == 0 ? 1.0 : -1.0; vec2 c = vec2(sg * 0.07 * uH / 1.75, uHipY - 0.015 * uH);
      vec2 d = vec2(P.x - c.x, P.y - c.y); float inPocket = step(abs(d.x), 0.03 * uH / 1.75) * step(d.y, 0.02 * uH / 1.75) * step(-0.045 * uH / 1.75 + abs(d.x) * 0.4, d.y) * step(P.z, uNeckB.z * 0.3 - 0.02);
      float edge = inPocket * (1.0 - step(abs(d.x), 0.028 * uH / 1.75) * step(-0.043 * uH / 1.75 + abs(d.x) * 0.4, d.y) * step(d.y, 0.018 * uH / 1.75));
      col = mix(col, vec3(0.75, 0.48, 0.16), edge * 0.8);
    }
  } else if (fab == 3) { hgt += (fbm(P * 900.0) - 0.5) * 0.00012; rough = 0.95; col *= 0.95 + 0.08 * fbm(P * 220.0); }
  else { hgt += (vnoise(P * 1600.0) - 0.5) * 0.00002; rough = 0.45; col *= 0.97 + 0.05 * vnoise(P * 90.0); }
  int gar = int(uGarment + 0.5);
  if (gar == 5) { // button shirt: a placket down the front with buttons
    float front = step(0.0, N.z) * step(P.y, uNeckB.y);
    float plk = front * (1.0 - smoothstep(0.009, 0.011, abs(P.x)));
    col = mix(col, col * 0.92, plk);
    float by = fract((P.y - uChestY) / 0.075); float btn = front * (1.0 - smoothstep(0.0035, 0.0048, length(vec2(P.x, (by - 0.5) * 0.075))));
    col = mix(col, mix(uC2, vec3(0.9), 0.5), btn); hgt += btn * 0.0006; rough = mix(rough, 0.3, btn);
  }
  // deep creases catch less light of every kind, so the paint itself darkens a little there too
  col *= mix(1.0, vAO, 0.3);
  // folds: cloth never lies perfectly smooth (without them it read as plastic). A soft drape everywhere; on tops,
  // folds falling from the armpits and bunching above the hem; on trousers, creases behind the knees and the
  // cloth stacking above the hem
  if (gar != 10) {
    float fold = (fbm(P * vec3(9.0, 5.0, 9.0) + 7.0) - 0.5) * 0.002;
    if (gar <= 6) {
      float side = smoothstep(0.25, 0.85, abs(N.x));
      float band = smoothstep(uHipY, uHipY + 0.06 * uH, P.y) * (1.0 - smoothstep(uChestY - 0.02 * uH, uChestY + 0.03 * uH, P.y));
      float diag = sin((P.y * 0.8 + abs(P.x) * 0.6) * 150.0 + vnoise(P * 18.0) * 5.0);
      fold += diag * 0.0013 * band * (0.3 + 0.7 * side) * smoothstep(0.3, 0.65, vnoise(P * 9.0 + 3.0));
      float hemB = (1.0 - smoothstep(uHipY, uHipY + 0.07 * uH, P.y)) * step(uHipY - 0.06 * uH, P.y);
      fold += sin(P.y * 260.0 + vnoise(P * 25.0) * 6.0) * 0.001 * hemB * smoothstep(0.25, 0.6, vnoise(P * 11.0 + 9.0));
    } else if (gar <= 9) {
      float knee = 1.0 - smoothstep(0.0, 0.05 * uH, abs(P.y - uKneeY));
      fold += sin(P.y * 230.0 + vnoise(P * 30.0) * 5.0) * 0.0009 * knee * smoothstep(0.1, 0.6, -N.z);
      float stack = 1.0 - smoothstep(uAnkY + 0.03 * uH, uAnkY + 0.1 * uH, P.y);
      fold += sin(P.y * 200.0 + vnoise(P * 22.0) * 6.0) * 0.001 * stack;
    }
    hgt += fold; col *= 1.0 - 40.0 * max(0.0, -fold);
  }
  if (uMode < 0.5) gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  else gl_FragColor = vec4(vAO, clamp(rough, 0.05, 1.0), clamp(0.5 + hgt * 200.0, 0.0, 1.0), 1.0); // occlusion, roughness, height
}
`;

// Animals: the coat's colors laid out over the body from where each point sits on it (along the spine, up or
// down the flank, down a leg, out along the tail or an ear, on the face), so every pattern follows the body the
// way real coats do: stripes run round it, spots shrink on the legs and face, bellies are lighter. The second
// pass also writes, in its alpha, how much fur grows there (scars are bare), which the layered fur reads.
const FUR_VERT = /* glsl */`
attribute vec4 slots; attribute vec3 coordsA; attribute vec3 coordsB; attribute float ao; attribute float region; attribute float mane;
varying vec3 vP; varying vec3 vN; varying vec4 vS; varying vec3 vCA; varying vec3 vCB; varying float vAO; varying float vR; varying float vMane;
void main() { vP = position; vN = normal; vS = slots; vCA = coordsA; vCB = coordsB; vAO = ao; vR = region; vMane = mane; gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); gl_PointSize = 2.0; }
`;
const FUR_FRAG = /* glsl */`
precision highp float;
varying vec3 vP; varying vec3 vN; varying vec4 vS; varying vec3 vCA; varying vec3 vCB; varying float vAO; varying float vR; varying float vMane;
uniform float uMode;
uniform vec3 uC1, uC2, uC3, uBelly, uNoseC, uSkin, uHornC, uManeC;
uniform float uManeK;
uniform float uPattern, uScale, uAmount, uSoft, uSeed;
uniform float uCounter, uSocks, uBlaze, uChestW, uTailTip, uMask, uEarTips, uLegDark, uGray, uShine, uMouthOpen;
uniform float uHs, uh, uEyeRad;
uniform vec3 uNoseP, uEyeL, uEyeR, uO, uHeadC, uMouth, uChestP;
uniform int uScarCount; uniform vec3 uScarP[${MAX_SCARS}]; uniform vec3 uScarN[${MAX_SCARS}]; uniform vec3 uScarT[${MAX_SCARS}]; uniform vec4 uScarA[${MAX_SCARS}]; uniform float uScarK[${MAX_SCARS}];
${NOISE}
// the nearest and second-nearest of a scatter of points (distances) and the nearest one's own random number
vec3 cell2(vec3 p) {
  vec3 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z)); vec3 o = vec3(hash3(i + g), hash3(i + g + 31.7), hash3(i + g + 77.3));
    vec3 r = g + o - f; float dd = dot(r, r);
    if (dd < d1) { d2 = d1; d1 = dd; id = hash3(i + g + 5.1); } else if (dd < d2) d2 = dd;
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
${SCAR_GLSL}
// 1 inside the stripes of a coordinate u (one stripe per unit, centred on whole numbers) that fill a share w of each period
float band(float u, float w, float sw) { float f = abs(fract(u) - 0.5) * 2.0; return smoothstep(1.0 - w - sw, 1.0 - w + sw, f); }
vec3 warp3(vec3 q, float k) { return q + k * (vec3(fbm(q), fbm(q + 5.2), fbm(q + 9.7)) - 0.5); }
void main() {
  vec3 P = vP; vec3 N = normalize(vN); int rg = int(vR + 0.5);
  vec3 X = P / uHs; // shoulder heights
  vec3 Xs = X / uScale + vec3(uSeed * 37.1, uSeed * 11.3, uSeed * 23.7);
  float side = vCB.z, along = vCB.y, hd = vCB.x, legT = max(vCA.x, vCA.y), tl = vCA.z;
  bool isLeg = rg >= 5 && rg <= 8, isHead = rg == 2 || rg == 4, isEar = rg == 3, isTail = rg == 9, isNeck = rg == 1, isBody = rg == 0;
  float outer = sign(P.x) * N.x; // +1 on the outside of a leg, -1 on its inside
  float sw = mix(0.012, 0.2, uSoft); // how soft the pattern's edges are
  vec3 col = uC1;
  // lighter underneath: the belly, the throat and under the jaw, the inside of the legs and the underside of the tail
  float bellyM = smoothstep(0.08, -0.62, side + (fbm(Xs * 4.0) - 0.5) * 0.25);
  if (isLeg) bellyM = (1.0 - smoothstep(-0.45, 0.35, outer)) * (1.0 - smoothstep(1.4, 2.9, legT)) * 0.85;
  if (isTail) bellyM = smoothstep(0.1, -0.7, side) * 0.7;
  if (isEar) bellyM = 0.0;
  col = mix(col, uBelly, bellyM * uCounter);

  // the pattern: pm is how much of the pattern color shows, pm3 the third color
  float pm = 0.0, pm3 = 0.0; int pat = int(uPattern + 0.5); float A = uAmount;
  if (pat == 1) { // two-tone: the pattern color underneath, on the lower face and down the legs
    float b = mix(-0.75, 0.55, A) + (fbm(Xs * 3.0) - 0.5) * 0.35;
    pm = 1.0 - smoothstep(b - sw - 0.04, b + sw + 0.04, side);
    if (isLeg) { float t = mix(3.8, 1.3, A); pm = max(pm, smoothstep(t - 0.2, t + 0.2, legT)); }
    if (isHead) pm = max(pm, (1.0 - smoothstep(mix(0.3, 0.6, A), mix(0.62, 0.95, A), distance(P, uNoseP) / max(1e-4, distance(uNoseP, uO) + 0.25 * uh))) * (1.0 - smoothstep(0.35, 0.6, side)));
    if (isEar) pm = 0.0;
  } else if (pat == 2) { // tuxedo: white chest, belly, paws and chin on a dark coat
    float b = mix(-0.75, 0.05, A) + (fbm(Xs * 3.0) - 0.5) * 0.3;
    pm = 1.0 - smoothstep(b - sw, b + sw, side);
    if (isBody || isNeck) pm = max(pm, (1.0 - smoothstep(0.12, 0.24, abs(X.x))) * smoothstep(uChestP.z - 0.4 * uHs, uChestP.z - 0.05 * uHs, P.z) * (1.0 - smoothstep(-0.2, 0.35, side)));
    if (isLeg) { float t = mix(4.5, 2.6, A); pm = max(pm, smoothstep(t - 0.15, t + 0.15, legT + (vnoise(X * 30.0) - 0.5) * 0.2)); }
    if (isHead) pm = max(pm, (1.0 - smoothstep(0.3, 0.55, distance(P, uMouth) / uh)) * (1.0 - smoothstep(-0.1, 0.25, side)));
    if (isEar || isTail) pm = 0.0;
  } else if (pat == 3) { // patches
    vec3 q = warp3(Xs * 1.3, 1.2); float t = mix(0.72, 0.3, A);
    pm = smoothstep(t - sw * 0.5, t + sw * 0.5, fbm(q));
  } else if (pat == 4) { // calico: patches of two colors on white, white underneath
    vec3 q = warp3(Xs * 1.8, 1.0); float t = mix(0.7, 0.34, A);
    float m = smoothstep(t - sw * 0.5, t + sw * 0.5, fbm(q));
    if (!isLeg) m *= 1.0 - 0.85 * smoothstep(-0.1, -0.6, side); else m *= 1.0 - smoothstep(1.8, 3.0, legT);
    float which = smoothstep(0.44, 0.56, fbm(Xs * 2.4 + 11.0));
    pm = m * (1.0 - which); pm3 = m * which;
  } else if (pat == 5) { // tabby: narrow stripes round the body, a line down the spine, rings on the legs and tail, the M on the forehead
    // narrow, wavy stripes that break up here and there (a real coat's are never ruled lines), on a ticked coat
    float wob = (fbm(Xs * 2.5) - 0.5) * 1.5 + (fbm(Xs * 7.0) - 0.5) * 0.5;
    float w = mix(0.16, 0.38, A) * (0.65 + 0.7 * fbm(Xs * 6.0)) * smoothstep(-0.8, -0.1, side);
    pm = band(X.z * 10.0 / uScale + side * 1.2 + wob, w, sw * 0.6) * smoothstep(0.22, 0.42, fbm(Xs * 4.5 + 3.1));
    col *= 0.86 + 0.28 * vnoise(X * 140.0);
    if (isBody || isTail) pm = max(pm, smoothstep(0.8, 0.94, side));
    if (isNeck) pm = band(along * 4.0 / uScale + wob * 0.4, w * 0.8, sw * 0.6);
    if (isLeg) pm = band(legT * 2.3 / uScale + wob * 0.3, mix(0.18, 0.4, A), sw * 0.6) * smoothstep(-0.5, 0.3, outer) * (1.0 - smoothstep(3.6, 4.4, legT));
    if (isTail) pm = max(band(tl * 1.4 / uScale, mix(0.25, 0.45, A), sw * 0.6), smoothstep(7.0, 7.6, tl));
    if (isHead) {
      vec3 q = (P - uO) / uh;
      float fore = smoothstep(0.04, 0.2, q.y) * (1.0 - smoothstep(0.25, 0.4, abs(q.x)));
      pm = band(q.x * 9.0, 0.35, sw) * fore;
      for (int k = 0; k < 2; k++) { vec3 E = k == 0 ? uEyeL : uEyeR; float s = sign(E.x - uO.x); vec3 a = E + vec3(s * 0.08, -0.02, -0.05) * uh, b2 = E + vec3(s * 0.34, -0.14, -0.42) * uh; pm = max(pm, 1.0 - smoothstep(0.022, 0.05, segDist(P, a, b2) / uh)); }
      pm = max(pm, smoothstep(0.75, 0.9, side) * smoothstep(1.2, 1.6, hd) * 0.8);
    }
    if (isEar) pm = 0.0;
  } else if (pat == 6) { // tiger: bold, broken, often forked stripes; stripes on the face, rings on the tail
    float wob = (fbm(Xs * 1.5) - 0.5) * 1.6 + (vnoise(Xs * 7.0) - 0.5) * 0.3;
    float taper = smoothstep(-0.7, -0.05, side);
    float w = mix(0.14, 0.34, A) * (0.6 + 0.8 * fbm(Xs * 3.3 + 4.0)) * taper;
    float u = X.z * 4.2 / uScale + side * 0.6 + wob;
    pm = band(u, w, sw * 0.5) * smoothstep(0.22, 0.38, fbm(vec3(u * 2.0, side * 3.0, 1.7)));
    if (isNeck) pm = band(along * 3.2 / uScale + wob * 0.5, w * 0.9, sw * 0.5);
    if (isLeg) pm = band(legT * 2.6 / uScale + wob * 0.4, mix(0.12, 0.3, A), sw * 0.5) * (1.0 - 0.7 * smoothstep(1.5, 3.5, legT)) * smoothstep(-0.3, 0.4, outer);
    if (isTail) pm = max(band(tl * 1.5 / uScale + 0.3, mix(0.25, 0.45, A), sw * 0.5) * smoothstep(0.5, 1.5, tl), smoothstep(7.2, 7.8, tl));
    if (isHead) { vec3 q = (P - uO) / uh; pm = band(abs(q.x) * 4.5 + q.y * 2.5 + wob * 0.3, 0.24, sw * 0.5) * smoothstep(0.02, 0.22, q.y) * (1.0 - smoothstep(0.55, 0.8, abs(q.x))); pm = max(pm, band(q.y * 7.0 + abs(q.x) * 2.0, 0.22, sw) * smoothstep(0.25, 0.45, abs(q.x)) * (1.0 - smoothstep(-0.05, 0.2, q.y))); }
    if (isEar) pm = 0.0;
  } else if (pat == 7) { // zebra: wide even stripes, slanting over the rump, rings down the legs, a dark muzzle
    float wob = (fbm(Xs * 1.8) - 0.5) * 0.5; float w = mix(0.3, 0.7, A);
    float rump = smoothstep(1.7, 0.9, along);
    pm = band(mix(X.z, X.z * 0.55 - X.y * 0.9, rump) * 5.5 / uScale + wob, w, sw * 0.4);
    if (isNeck) pm = band(along * 5.0 / uScale + wob, w, sw * 0.4);
    if (isLeg) pm = band(legT * 5.0 / uScale + wob * 0.3, w * 0.9, sw * 0.4);
    if (isHead) pm = max(band(hd * 8.0 / uScale + abs(P.x) / uh * 1.5 + wob, w * 0.85, sw * 0.4) * (1.0 - smoothstep(2.4, 2.7, hd)), smoothstep(2.4, 2.75, hd));
    if (isTail) pm = band(tl * 2.0, 0.5, sw);
    if (isEar) pm = band(tl * 3.0, 0.4, sw);
  } else if (pat == 8) { // rosettes: broken rings round a slightly darker middle; solid spots on the legs, head and belly
    bool small = isLeg || isHead || isTail || isNeck || side < -0.45;
    vec3 q = warp3(X * (small ? 9.5 : 5.5) / uScale + vec3(uSeed * 13.0), 0.6);
    vec3 c = cell2(q); float r0 = mix(0.2, 0.3, A) * (0.8 + 0.4 * c.z), r1 = r0 + mix(0.1, 0.18, A);
    float ring = smoothstep(r0 - sw * 0.3, r0 + 0.02, c.x) * (1.0 - smoothstep(r1 - 0.02, r1 + sw * 0.3, c.x)) * smoothstep(0.34, 0.5, vnoise(q * 3.3 + c.z * 17.0));
    float mid = (1.0 - smoothstep(r0 - 0.05, r0, c.x)) * 0.28;
    float spot = 1.0 - smoothstep(r0 * 0.75, r0 * 0.75 + 0.03 + sw * 0.2, c.x);
    pm = small ? spot : max(ring, mid);
    if (isTail) pm = max(pm, band(tl * 1.3, 0.35, sw) * smoothstep(5.0, 6.0, tl));
    if (isEar) pm = 0.0;
  } else if (pat == 9) { // spots
    bool small = isLeg || isHead || isTail;
    vec3 q = X * (small ? 8.0 : 5.0) / uScale + vec3(uSeed * 13.0); q += (vnoise(q * 2.5) - 0.5) * 0.25;
    vec3 c = cell2(q); float r = mix(0.12, 0.38, A) * (0.7 + 0.6 * c.z);
    pm = 1.0 - smoothstep(r - 0.02 - sw * 0.2, r + 0.02 + sw * 0.2, c.x + (vnoise(q * 8.0) - 0.5) * 0.06);
    if (isEar) pm *= 0.5;
  } else if (pat == 10) { // giraffe: patches parted by pale lines
    vec3 q = warp3(X * ((isLeg || isHead) ? 5.8 : 3.2) / uScale + vec3(uSeed * 13.0), 0.7);
    vec3 c = cell2(q); float lw = mix(0.12, 0.02, A); // on a surface through 3D cells, 0.065 leaves about a quarter as pale lines
    pm = smoothstep(lw - 0.02 - sw * 0.2, lw + 0.02 + sw * 0.2, c.y - c.x + (vnoise(q * 9.0) - 0.5) * 0.05);
    if (isLeg) pm *= 1.0 - smoothstep(2.2, 3.4, legT); else pm *= 1.0 - 0.8 * smoothstep(-0.4, -0.85, side);
  } else if (pat == 11) { // points: a darker face, ears, legs and tail
    float face = 1.0 - smoothstep(0.55, 1.2, distance(P, uNoseP) / max(1e-4, distance(uNoseP, uO) + 0.55 * uh));
    pm = isHead ? face : isEar ? 1.0 : isLeg ? smoothstep(1.2, 3.4, legT) : isTail ? smoothstep(0.2, 2.6, tl) : smoothstep(0.2, 1.2, side) * 0.3 * A;
    pm *= mix(0.7, 1.0, A);
  } else if (pat == 12) { // saddle: a dark back
    float b = mix(0.75, -0.25, A) + (fbm(Xs * 3.0) - 0.5) * 0.3;
    pm = smoothstep(b - sw, b + sw, side) * smoothstep(0.6, 1.2, along) * (1.0 - smoothstep(3.3, 4.2, along));
    if (isTail) pm = smoothstep(-0.2, 0.4, side) * (1.0 - 0.5 * smoothstep(5.5, 8.0, tl));
    if (isNeck) pm = smoothstep(b + 0.2 - sw, b + 0.2 + sw, side) * 0.8;
    if (isHead) pm = smoothstep(0.75, 0.95, side) * 0.5;
    if (isEar) pm = 0.6;
    if (isLeg) pm = 0.0;
  } else if (pat == 13) { // sable: dark-tipped hairs over the back, fading down the sides
    float streak = vnoise(vec3(X.x * 60.0, X.y * 60.0, X.z * 15.0)) * 0.6 + vnoise(X * 140.0) * 0.4;
    pm = smoothstep(-0.3, 0.9, side) * mix(0.4, 1.0, A) * (0.55 + 0.6 * streak);
    if (isLeg) pm *= 0.35 * (1.0 - smoothstep(1.5, 3.0, legT));
    if (isHead) pm = smoothstep(0.3, 0.95, side) * 0.7 * (0.55 + 0.6 * streak);
    if (isEar) pm = 0.7;
    if (isTail) pm = smoothstep(-0.3, 0.6, side) * (0.6 + 0.5 * streak) + smoothstep(7.0, 7.8, tl);
  } else if (pat == 14) { // merle: torn dark blotches and flecks on a paler coat
    vec3 q = warp3(Xs * 2.6, 0.8); float t = mix(0.66, 0.5, A);
    pm = max(smoothstep(t - sw * 0.3, t + sw * 0.3, fbm(q)), 0.9 * smoothstep(0.72, 0.76, vnoise(Xs * 11.0)));
  } else if (pat == 15) { // brindle: fine, streaky dark stripes
    float wob = (fbm(Xs * 2.0) - 0.5) * 2.2 + (vnoise(Xs * 9.0) - 0.5) * 0.6;
    pm = band(X.z * 9.0 / uScale + side * 1.1 + wob, mix(0.15, 0.45, A) * (0.6 + 0.8 * vnoise(Xs * 5.0)), sw * 0.6) * smoothstep(-0.8, -0.2, side);
    if (isLeg) pm = band(legT * 3.5 / uScale + wob * 0.5, mix(0.15, 0.4, A), sw) * 0.8;
    if (isHead) pm *= 0.4;
  } else if (pat == 16) { // dapples: pale rounds in a darker net on the flanks and rump; darker legs and head
    vec3 q = X * 7.0 / uScale + vec3(uSeed * 13.0); q += (vnoise(q * 1.5) - 0.5) * 0.4;
    vec3 c = cell2(q); float r = mix(0.25, 0.42, A) * (0.8 + 0.4 * c.z);
    pm = smoothstep(r - 0.06 - sw * 0.3, r + 0.06 + sw * 0.3, c.x);
    float where = smoothstep(-0.6, 0.2, side) * (isLeg ? 1.0 - smoothstep(1.5, 2.5, legT) : 1.0);
    pm = mix(1.0, pm, where * 0.85);
    if (isHead) pm = mix(pm, 1.0, 0.6);
  } else if (pat == 17) { // ticked: banded hairs, a fine salt-and-pepper
    float sp = vnoise(X * 260.0 / uScale) * 0.65 + vnoise(X * 520.0 / uScale) * 0.35;
    pm = smoothstep(0.5, 0.62, sp) * mix(0.4, 1.0, A) + smoothstep(0.85, 0.97, side) * 0.5 * A;
    if (isLeg) pm *= 0.6;
  }
  col = mix(col, uC2, clamp(pm, 0.0, 1.0));
  col = mix(col, uC3, clamp(pm3, 0.0, 1.0));

  // markings
  vec3 dark = uC1 * 0.12 + vec3(0.014, 0.012, 0.011);
  vec3 white = mix(uC3, vec3(0.92, 0.91, 0.89), 0.55);
  if (uLegDark > 0.0 && isLeg) { float t = mix(4.6, 1.5, uLegDark); col = mix(col, dark, smoothstep(t - 0.3, t + 0.3, legT + (vnoise(X * 20.0) - 0.5) * 0.3)); }
  if (uMask > 0.0 && isHead) {
    float r = mix(0.12, 0.4, uMask);
    float m = 1.0 - smoothstep(r - 0.06, r + 0.08, segDist(P, uNoseP, uO) / uh + (vnoise(X * 30.0) - 0.5) * 0.05);
    for (int k = 0; k < 2; k++) { vec3 E = k == 0 ? uEyeL : uEyeR; m = max(m, (1.0 - smoothstep(0.0, 0.14, (distance(P, E) - uEyeRad * 1.3) / uh)) * uMask); }
    col = mix(col, uC2 * 0.5 + dark * 0.5, m);
  }
  if (uEarTips > 0.0 && isEar) { float t = mix(0.95, 0.25, uEarTips); col = mix(col, dark, smoothstep(t - 0.08, t + 0.08, tl)); }
  if (uSocks > 0.0 && isLeg) { float t = mix(4.7, 2.0, uSocks); col = mix(col, white, smoothstep(t - 0.12, t + 0.12, legT + (vnoise(X * 25.0) - 0.5) * 0.25)); }
  if (uBlaze > 0.0 && isHead) {
    float bw = mix(0.04, 0.3, uBlaze) * (1.0 + 0.8 * smoothstep(2.0, 2.8, hd));
    col = mix(col, white, smoothstep(1.3, 1.6, hd) * step(-0.25, side) * (1.0 - smoothstep(bw - 0.02, bw + 0.03, abs(P.x) / uh)));
  }
  if (uChestW > 0.0 && (isBody || isNeck)) {
    float d = distance(P, uChestP) / (uHs * mix(0.1, 0.42, uChestW));
    col = mix(col, white, (1.0 - smoothstep(0.7, 1.0, d + (vnoise(X * 12.0) - 0.5) * 0.3)) * smoothstep(0.35, -0.15, side));
  }
  // a mane in its own color (a lion's darker, a horse's black or flaxen), streaky like long hair, the colors
  // blending where it thins out
  if (uManeK > 0.0 && vMane > 0.0) {
    float streak = 0.82 + 0.3 * vnoise(X * vec3(40.0, 9.0, 40.0)) + 0.12 * vnoise(X * 160.0);
    col = mix(col, uManeC * streak, smoothstep(0.0, 0.75, vMane + (vnoise(X * 18.0) - 0.5) * 0.3) * uManeK);
  }
  if (uTailTip > 0.0 && isTail) { float t = mix(7.9, 5.2, uTailTip); col = mix(col, white, smoothstep(t - 0.2, t + 0.2, tl)); }
  if (uGray > 0.0) {
    float g = (isHead ? (1.0 - smoothstep(0.2, 0.75, segDist(P, uNoseP, uO) / uh)) * uGray : 0.0) + uGray * 0.35 * smoothstep(0.55, 0.75, vnoise(P * 900.0));
    col = mix(col, vec3(0.72, 0.71, 0.69), clamp(g, 0.0, 0.85));
  }
  // hair by hair: streaks along the way the coat lies, and a gentle unevenness
  float streak = vnoise(isLeg ? vec3(P.x * 1400.0, P.y * 260.0, P.z * 1400.0) : vec3(P.x * 1300.0, P.y * 1300.0, P.z * 260.0));
  col *= (0.92 + 0.16 * streak) * (0.95 + 0.1 * fbm(X * 9.0));

  // bare parts: inside the ears, the nose and pads, claws, hooves and horns, inside the mouth and nostrils
  float hgt = 0.0, rough = mix(0.86, 0.42, uShine);
  col = mix(col, mix(uSkin * vec3(1.05, 0.88, 0.86), col, 0.18), vS.w * 0.9); rough = mix(rough, 0.55, vS.w);
  vec3 cn = cell2(P / max(1e-4, uh * 0.014)); float pebble = smoothstep(0.0, 0.45, cn.y - cn.x);
  col = mix(col, uNoseC * (0.78 + 0.32 * pebble), vS.x); hgt += vS.x * pebble * uh * 0.0025; rough = mix(rough, mix(0.5, 0.26, pebble), vS.x);
  vec3 ker = uHornC * (0.82 + 0.3 * fbm(P / max(1e-4, uh) * 30.0));
  float nearMouth = 1.0 - smoothstep(0.3, 0.6, distance(P, uMouth) / uh);
  if (rg == 10) { float ring = pow(abs(sin(length(P - uHeadC) / max(1e-4, uh) * 70.0)), 4.0); ker *= 0.9 + 0.18 * ring; hgt += vS.y * ring * 0.0004; }
  else ker *= 0.9 + 0.2 * vnoise(vec3(P.x * 900.0, P.y * 60.0, P.z * 900.0));
  // the lips and the inside of a closed mouth are dark (pigmented like the nose); teeth, gums and the tongue
  // only show as the mouth opens
  float open = smoothstep(0.02, 0.25, uMouthOpen);
  vec3 lipC = uNoseC * 0.42 + vec3(0.01, 0.008, 0.007);
  ker = mix(ker, mix(lipC, vec3(0.86, 0.82, 0.72), open), nearMouth * step(float(rg), 2.5)); // teeth
  col = mix(col, ker, vS.y); rough = mix(rough, mix(0.42, 0.3, nearMouth), vS.y);
  float nearNose = 1.0 - smoothstep(0.15, 0.3, distance(P, uNoseP) / uh);
  col = mix(col, lipC, smoothstep(0.02, 0.3, vS.z) * (1.0 - vS.x) * 0.92); // the lips (pigmented, like the nose)
  vec3 gum = mix(vec3(0.07, 0.02, 0.02), uSkin * vec3(0.55, 0.25, 0.25), 0.5);
  vec3 inner = mix(lipC * 0.5, gum, open * (1.0 - nearNose));
  vec3 tongue = vec3(0.72, 0.36, 0.38) * (0.92 + 0.12 * vnoise(P * 2000.0));
  inner = mix(inner, tongue, uMouthOpen * step(P.y, uMouth.y + 0.01 * uh) * (1.0 - nearNose) * nearMouth);
  // wet inside an open mouth; a closed mouth's line is in shadow and reflects little
  float inW = smoothstep(0.3, 0.75, vS.z); col = mix(col, inner, inW); rough = mix(rough, mix(1.0, 0.3, open), max(inW, smoothstep(0.1, 0.4, vS.z) * (1.0 - open)));
  scars(P, col, hgt, rough);
  col *= mix(1.0, vAO, 0.35);
  if (uMode < 0.5) gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  else gl_FragColor = vec4(vAO, clamp(rough, 0.05, 1.0), clamp(0.5 + hgt * 200.0, 0.0, 1.0), 0.51 + 0.49 * clamp(1.0 - scarCover * 0.95, 0.0, 1.0));
}
`;

const DILATE_FRAG = /* glsl */`
precision highp float;
uniform sampler2D uSrc; uniform vec2 uTexel; varying vec2 vUv;
void main() {
  vec4 c = texture2D(uSrc, vUv);
  if (c.a > 0.5) { gl_FragColor = c; return; }
  vec4 s = vec4(0.0); float n = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 t = texture2D(uSrc, vUv + vec2(float(x), float(y)) * uTexel); if (t.a > 0.5) { s += t; n += 1.0; } }
  gl_FragColor = n > 0.0 ? vec4(s.rgb / n, 1.0) : vec4(0.0);
}
`;

// A tangent-space normal map from the painted height, worked out texel by texel in texture space. (Working it
// out on screen while drawing goes wrong where two patches of the texture meet and shows as dark specks.)
const NORMAL_FRAG = /* glsl */`
precision highp float;
uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uK; varying vec2 vUv;
float H(vec2 o) { return (texture2D(uSrc, vUv + o * uTexel).b - 0.5) / 200.0; }
void main() {
  float du = (H(vec2(1.0, 0.0)) - H(vec2(-1.0, 0.0))) * uK, dv = (H(vec2(0.0, 1.0)) - H(vec2(0.0, -1.0))) * uK;
  gl_FragColor = vec4(normalize(vec3(-du, -dv, 1.0)) * 0.5 + 0.5, 1.0);
}
`;

/** Metres of surface per unit of texture coordinate (the atlas packs every patch at the same scale). */
export function metresPerUV(g) {
  if (g.userData.mPerUV) return g.userData.mPerUV;
  const P = g.getAttribute('position'), U = g.getAttribute('uv'), I = g.index; if (!P || !U || !I) return 1;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); let area = 0, uvArea = 0;
  for (let i = 0; i < I.count; i += 3) {
    const i0 = I.getX(i), i1 = I.getX(i + 1), i2 = I.getX(i + 2);
    a.fromBufferAttribute(P, i0); b.fromBufferAttribute(P, i1); c.fromBufferAttribute(P, i2); area += b.sub(a).cross(c.sub(a)).length() / 2;
    const u0 = U.getX(i0), v0 = U.getY(i0); uvArea += Math.abs((U.getX(i1) - u0) * (U.getY(i2) - v0) - (U.getX(i2) - u0) * (U.getY(i1) - v0)) / 2;
  }
  return (g.userData.mPerUV = uvArea > 0 ? Math.sqrt(area / uvArea) : 1);
}

const lin = (hex) => new THREE.Color(hex || '#000000'); // THREE.Color converts sRGB hex to linear
const v3 = (a) => new THREE.Vector3(...(a || [0, 0, 0]));

/** Paints a character's textures. One per viewer; its render targets are reused between paints. */
export class Baker {
  constructor(renderer) {
    this.r = renderer; this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { uSrc: { value: null }, uTexel: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: DILATE_FRAG, depthTest: false, depthWrite: false,
    }));
    this.quad.frustumCulled = false; this.quadScene = new THREE.Scene(); this.quadScene.add(this.quad);
    this.nquad = new THREE.Mesh(this.quad.geometry, new THREE.ShaderMaterial({
      uniforms: { uSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uK: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: NORMAL_FRAG, depthTest: false, depthWrite: false,
    }));
    this.nquad.frustumCulled = false; this.normalScene = new THREE.Scene(); this.normalScene.add(this.nquad);
    this.skinMat = new THREE.ShaderMaterial({ uniforms: skinUniforms(), vertexShader: VERT, fragmentShader: SKIN_FRAG, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
    this.clothMat = new THREE.ShaderMaterial({ uniforms: clothUniforms(), vertexShader: VERT, fragmentShader: CLOTH_FRAG, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
    this.furMat = null; // made the first time an animal is painted
    this.targets = new Map(); this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.skinMat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.scene.add(this.mesh);
    // every point also paints its own texel first, so even a sliver the triangles miss gets color to spread from
    this.points = new THREE.Points(this.mesh.geometry, this.skinMat); this.points.frustumCulled = false; this.points.renderOrder = 0; this.scene.add(this.points);
  }
  /** A pair of textures (color and surface) of a size, kept under a name. */
  target(name, size) {
    let t = this.targets.get(name);
    if (t && t.size === size) return t;
    if (t) { t.color.dispose(); t.data.dispose(); t.tmp.dispose(); t.tmpLin.dispose(); t.normal.dispose(); }
    // the finished textures have mipmaps; the scratch ones used while spreading edges are read texel by texel
    const mk = (srgb, mips) => new THREE.WebGLRenderTarget(size, size, { type: THREE.UnsignedByteType, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter, magFilter: mips ? THREE.LinearFilter : THREE.NearestFilter, depthBuffer: false });
    t = { size, color: mk(true, true), data: mk(false, true), tmp: mk(true, false), tmpLin: mk(false, false), normal: mk(false, true) };
    for (const x of [t.color, t.data, t.normal]) { x.texture.anisotropy = 4; x.texture.wrapS = x.texture.wrapT = THREE.ClampToEdgeWrapping; }
    this.targets.set(name, t); return t;
  }
  run(geometry, material, t, strength = 1) {
    const r = this.r; const prevRT = r.getRenderTarget(); const prevClear = r.getClearColor(new THREE.Color()); const prevAlpha = r.getClearAlpha(); const prevAuto = r.autoClear; const prevXR = r.xr.enabled;
    r.xr.enabled = false; r.autoClear = false; r.setClearColor(0x000000, 0);
    if (!geometry.getAttribute('ao')) geometry.setAttribute('ao', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count).fill(1), 1));
    this.mesh.geometry = geometry; this.mesh.material = material; this.points.geometry = geometry; this.points.material = material;
    for (const [mode, rt, tmp] of [[0, t.color, t.tmp], [1, t.data, t.tmpLin]]) {
      material.uniforms.uMode.value = mode;
      r.setRenderTarget(rt); r.clear(); r.render(this.scene, this.cam);
      // spread the edge texels outward so texture filtering never pulls in the empty background
      let src = rt, dst = tmp;
      for (let i = 0; i < 6; i++) { this.quad.material.uniforms.uSrc.value = src.texture; this.quad.material.uniforms.uTexel.value.set(1 / t.size, 1 / t.size); r.setRenderTarget(dst); r.clear(); r.render(this.quadScene, this.cam); const k = src; src = dst; dst = k; }
      // six passes end where they started
    }
    // the normal map from the finished height
    const texelM = metresPerUV(geometry) / t.size; const nu = this.nquad.material.uniforms;
    nu.uSrc.value = t.data.texture; nu.uTexel.value.set(1 / t.size, 1 / t.size); nu.uK.value = strength / (2 * Math.max(1e-6, texelM));
    r.setRenderTarget(t.normal); r.clear(); r.render(this.normalScene, this.cam);
    r.setRenderTarget(prevRT); r.setClearColor(prevClear, prevAlpha); r.autoClear = prevAuto; r.xr.enabled = prevXR;
    this.mesh.geometry = this.points.geometry = new THREE.BufferGeometry();
    return t;
  }
  /** Paint the skin. g: the body geometry (with slots, coordsA, coordsB); u: settings from skinSettings(). */
  skin(g, u, size = 2048) {
    const U = this.skinMat.uniforms; for (const [k, v] of Object.entries(u)) { if (!U[k]) continue; if (U[k].value?.copy && v?.isColor === undefined && Array.isArray(v)) U[k].value.set(...v); else if (U[k].value?.copy && (v?.isColor || v?.isVector3)) U[k].value.copy(v); else U[k].value = v; }
    return this.run(g, this.skinMat, this.target('skin', size), 0.7);
  }
  /** Paint an animal's coat. g: the body geometry (with slots, coords and region); u: settings from furSettings(). */
  fur(g, u, size = 2048) {
    this.furMat ||= new THREE.ShaderMaterial({ uniforms: { ...skinUniforms(), ...furUniforms() }, vertexShader: FUR_VERT, fragmentShader: FUR_FRAG, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
    for (const a of ['region', 'mane']) if (!g.getAttribute(a)) g.setAttribute(a, new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count), 1));
    const U = this.furMat.uniforms; for (const [k, v] of Object.entries(u)) { if (!U[k]) continue; if (U[k].value?.copy && (v?.isColor || v?.isVector3)) U[k].value.copy(v); else U[k].value = v; }
    return this.run(g, this.furMat, this.target('skin', size), 0.6);
  }
  /** Paint one garment. name: which texture pair to use. */
  cloth(name, g, u, size = 1024) {
    const U = this.clothMat.uniforms; for (const [k, v] of Object.entries(u)) { if (!U[k]) continue; if (U[k].value?.copy && (v?.isColor || v?.isVector3)) U[k].value.copy(v); else U[k].value = v; }
    return this.run(g, this.clothMat, this.target('cloth:' + name, size), 0.8);
  }
  /** A painted texture as a canvas (for saving the model), flipped the way image files are stored. */
  canvasOf(rt) {
    const w = rt.width, hh = rt.height; const px = new Uint8Array(w * hh * 4); this.r.readRenderTargetPixels(rt, 0, 0, w, hh, px);
    const c = document.createElement('canvas'); c.width = w; c.height = hh; const ctx = c.getContext('2d'); const img = ctx.createImageData(w, hh);
    for (let y = 0; y < hh; y++) img.data.set(px.subarray((hh - 1 - y) * w * 4, (hh - y) * w * 4), y * w * 4);
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    ctx.putImageData(img, 0, 0); return c;
  }
  dispose() { for (const t of this.targets.values()) { t.color.dispose(); t.data.dispose(); t.tmp.dispose(); t.tmpLin.dispose(); t.normal.dispose(); } this.targets.clear(); this.skinMat.dispose(); this.clothMat.dispose(); this.furMat?.dispose(); this.quad.material.dispose(); this.nquad.material.dispose(); this.quad.geometry.dispose(); }
}

function skinUniforms() {
  const u = {}; const f = (k, v = 0) => (u[k] = { value: v }); const c = (k) => (u[k] = { value: new THREE.Color() }); const v = (k) => (u[k] = { value: new THREE.Vector3() });
  ['uMode', 'uRed', 'uFreckles', 'uMoles', 'uWrinkles', 'uAgeSpots', 'uShine', 'uPores', 'uBlush', 'uAge', 'uFem', 'uLipAuto', 'uLipstick', 'uShadow', 'uLiner', 'uScalp', 'uScalpDens', 'uBeardStyle', 'uBeardDens', 'uBrowThick', 'uBrowArch',
    'uH', 'uh', 'uEyeRad', 'uMouthW', 'uHeadR', 'uHairFront', 'uRecede', 'uLidR', 'uHeadY', 'uShoulderY', 'uChestY', 'uHipY', 'uShoeKind', 'uSocks', 'uSockTop'].forEach((k) => f(k));
  ['uSkin', 'uLip', 'uLipstickC', 'uShadowC', 'uHairC', 'uBrowC', 'uBeardC', 'uShoe', 'uHorn', 'uTusk', 'uSockC'].forEach(c);
  ['uPart', 'uO', 'uEyeL', 'uEyeR', 'uMouth', 'uNose', 'uChin', 'uBrowL', 'uBrowR', 'uCheekL', 'uCheekR', 'uHeadC', 'uEarL', 'uEarR', 'uJawL', 'uJawR', 'uNeckB', 'uAnkL', 'uAnkR'].forEach(v);
  u.uScarCount = { value: 0 };
  u.uScarP = { value: Array.from({ length: MAX_SCARS }, () => new THREE.Vector3()) }; u.uScarN = { value: Array.from({ length: MAX_SCARS }, () => new THREE.Vector3(0, 0, 1)) };
  u.uScarT = { value: Array.from({ length: MAX_SCARS }, () => new THREE.Vector3(1, 0, 0)) }; u.uScarA = { value: Array.from({ length: MAX_SCARS }, () => new THREE.Vector4()) }; u.uScarK = { value: new Array(MAX_SCARS).fill(0) };
  return u;
}
function furUniforms() {
  const u = {}; const f = (k, v = 0) => (u[k] = { value: v }); const c = (k) => (u[k] = { value: new THREE.Color() }); const v = (k) => (u[k] = { value: new THREE.Vector3() });
  ['uPattern', 'uScale', 'uAmount', 'uSoft', 'uSeed', 'uCounter', 'uSocks', 'uBlaze', 'uChestW', 'uTailTip', 'uMask', 'uEarTips', 'uLegDark', 'uGray', 'uMouthOpen', 'uHs', 'uManeK'].forEach((k) => f(k));
  ['uC1', 'uC2', 'uC3', 'uBelly', 'uNoseC', 'uHornC', 'uManeC'].forEach(c);
  ['uNoseP', 'uChestP'].forEach(v);
  return u;
}
function clothUniforms() {
  return { uMode: { value: 0 }, uPattern: { value: 0 }, uFabric: { value: 0 }, uGarment: { value: 0 }, uH: { value: 1.75 }, uHipY: { value: 0.9 }, uWaistY: { value: 1 }, uChestY: { value: 1.3 }, uKneeY: { value: 0.5 }, uAnkY: { value: 0.08 }, uC1: { value: new THREE.Color() }, uC2: { value: new THREE.Color() }, uNeckB: { value: new THREE.Vector3() } };
}

// hairstyles with a part, and where it starts (behind it the hair falls straight back): the same lines as the
// hair builder's (a share of the head's radius for long styles, metres for the short side part)
const PART_FROM = { side: 0.005, bob: 0.15, shoulder: 0.15, long: 0.15, locs: 0.15 };
const BEARD_IDS = { none: 0, stubble: 1, mustache: 2, goatee: 3, short: 4, full: 5, chinstrap: 6 };
const SHOE_IDS = { sneakers: 0, boots: 1, dress: 2, barefoot: 0 };
const SOCK_COLORS = { white: '#e9e9e6', gray: '#8a8d91', black: '#161618' };
/** Socks: on or off, their color and how high they come (a little above the ankle bones). */
function sockSettings(p, M) {
  let k = p.socks || 'auto';
  if (k === 'auto') k = p.shoes === 'sneakers' ? 'white' : p.shoes === 'dress' ? 'black' : 'none';
  const on = k !== 'none' && M.ankleY != null;
  return { uSocks: on ? 1 : 0, uSockC: lin(k === 'color' ? p.shoeColor || '#f8fafc' : SOCK_COLORS[k] || '#e9e9e6'), uSockTop: on ? M.ankleY + 0.034 * M.H : -1 };
}
/** Uniform values for painting a human's skin from its settings, face marks and scars. */
export function skinSettings(p, M, scarList = []) {
  const hairC = lin(p.hairColor); const grayK = (p.hairGray || 0) / 100; if (grayK > 0) hairC.lerp(lin('#b8b6b2'), grayK * 0.8);
  const u = {
    uSkin: lin(p.skinColor), uRed: p.redness / 100, uFreckles: p.freckles / 100, uMoles: p.moles / 100, uWrinkles: p.wrinkles / 100, uAgeSpots: p.ageSpots / 100, uShine: p.skinShine / 100, uPores: p.skinDetail / 100, uBlush: p.blush / 100,
    uAge: p.age, uFem: M.fem, uLip: lin(p.lipColor || '#9a4a4a'), uLipAuto: p.lipColor ? 0 : 1, uLipstickC: lin(p.lipstickColor), uLipstick: p.lipstick / 100,
    uShadowC: lin(p.eyeshadowColor), uShadow: p.eyeshadow / 100, uLiner: p.eyeliner / 100,
    uHairC: hairC, uBrowC: lin(p.browColor || p.hairColor), uBeardC: lin(p.beardColor || p.hairColor),
    uScalp: p.hairStyle === 'bald' ? 0 : p.hairStyle === 'buzz' ? 0.92 : 0.98, uScalpDens: (p.hairDensity ?? 80) / 100, uBeardStyle: BEARD_IDS[p.beard] || 0, uBeardDens: (p.beardDensity ?? 75) / 100,
    uBrowThick: p.browThick / 100, uBrowArch: p.browArch / 100,
    uPart: PART_FROM[p.hairStyle] != null ? new THREE.Vector3(-((p.hairPart ?? -40) / 100) * 0.1 * M.h, PART_FROM[p.hairStyle] * (PART_FROM[p.hairStyle] > 0.01 ? M.headRadius : M.h / 0.23), 1) : new THREE.Vector3(),
    uH: M.H, uh: M.h, uEyeRad: M.eyeRadius, uMouthW: M.mouthW, uHeadR: M.headRadius, uLidR: M.lidR, uRecede: (p.hairlineHeight || 0) / 100,
    uHairFront: Math.atan2(M.O[1] + M.hairline * M.h - M.headCenter[1], M.O[2] + 0.04 * M.h - M.headCenter[2]) * 180 / Math.PI,
    uO: v3(M.O), uEyeL: v3(M.eyeL), uEyeR: v3(M.eyeR), uMouth: v3(M.mouth), uNose: v3(M.noseTip), uChin: v3(M.chin), uBrowL: v3(M.browL), uBrowR: v3(M.browR), uCheekL: v3(M.cheekL), uCheekR: v3(M.cheekR),
    uHeadC: v3(M.headCenter), uEarL: v3(M.earL), uEarR: v3(M.earR), uJawL: v3(M.jawL), uJawR: v3(M.jawR), uNeckB: v3(M.neckBase),
    uAnkL: M.ankleL ? v3(M.ankleL) : new THREE.Vector3(0, -10, 0), uAnkR: M.ankleR ? v3(M.ankleR) : new THREE.Vector3(0, -10, 0),
    uHeadY: M.headJoint[1], uShoulderY: M.shoulderY, uChestY: M.chestY, uHipY: M.hipY,
    uShoe: lin(p.shoeColor), uShoeKind: SHOE_IDS[p.shoes] || 0, uHorn: lin(p.hornColor), uTusk: lin('#e8dfc4'),
    ...sockSettings(p, M),
  };
  const list = scarList.slice(0, MAX_SCARS);
  u.uScarCount = list.length;
  u.uScarP = Array.from({ length: MAX_SCARS }, (_, i) => v3(list[i]?.p)); u.uScarN = Array.from({ length: MAX_SCARS }, (_, i) => v3(list[i]?.n || [0, 0, 1]).normalize());
  u.uScarT = Array.from({ length: MAX_SCARS }, (_, i) => { const s = list[i]; if (!s) return new THREE.Vector3(1, 0, 0); const n = v3(s.n).normalize(); const t = v3(s.t).normalize(); const a = ((s.angle || 0) * Math.PI) / 180; return t.applyAxisAngle(n, a).normalize(); });
  u.uScarA = Array.from({ length: MAX_SCARS }, (_, i) => { const s = list[i]; return s ? new THREE.Vector4((s.length ?? 6) / 100, ((s.width ?? 40) / 100) * 0.004, (s.age ?? 60) / 100, (s.depth ?? 0) / 100) : new THREE.Vector4(); });
  u.uScarK = Array.from({ length: MAX_SCARS }, (_, i) => Math.max(0, SCAR_TYPES.findIndex(([k]) => k === list[i]?.type)));
  return u;
}

const FUR_IDS = ['solid', 'bicolor', 'tuxedo', 'patches', 'calico', 'tabby', 'tiger', 'zebra', 'rosettes', 'spots', 'giraffe', 'points', 'saddle', 'sable', 'merle', 'brindle', 'dapple', 'ticked'];
/** Uniform values for painting an animal's coat from its settings, its marks and its scars. */
export function furSettings(p, M, scarList = []) {
  const k = (key, d = 0) => (p[key] ?? d) / 100;
  const c1 = lin(p.furColor);
  // an automatic belly: the main color, paler and a little warmer (most coats lighten underneath)
  const belly = p.bellyColor ? lin(p.bellyColor) : c1.clone().lerp(lin('#efe6d6'), 0.55);
  const u = skinSettings({ skinColor: p.skinColor || '#c9a592', redness: 0, freckles: 0, moles: 0, wrinkles: 0, ageSpots: 0, skinShine: 0, skinDetail: 0, blush: 0, age: 30, lipstick: 0, eyeshadow: 0, eyeliner: 0, hairColor: '#000000', browThick: 0, browArch: 0, hairStyle: 'bald', beard: 'none', shoes: 'barefoot' },
    { ...M, fem: 0, mouthW: 0, headRadius: M.h * 0.5, lidR: M.eyeRadius, hairline: 0, chin: M.mouth, browL: M.eyeL, browR: M.eyeR, cheekL: M.eyeL, cheekR: M.eyeR, jawL: M.mouth, jawR: M.mouth, headJoint: M.headJoint || M.O, shoulderY: M.withersY || M.H, chestY: M.chestY || 0, hipY: M.hipY || 0, waistY: 0 }, scarList);
  Object.assign(u, {
    uC1: c1, uC2: lin(p.furColor2), uC3: lin(p.furColor3), uBelly: belly, uNoseC: lin(p.noseColor), uHornC: lin(p.hornColor || '#5a4a3a'), uSkin: lin(p.skinColor || '#c9a592'),
    uManeC: p.maneColor ? lin(p.maneColor) : c1, uManeK: p.maneColor ? 1 : 0,
    uPattern: Math.max(0, FUR_IDS.indexOf(p.pattern)), uScale: Math.max(0.3, k('patternScale', 100)), uAmount: k('patternAmount', 50), uSoft: k('patternSoft', 30), uSeed: k('patternSeed', 0),
    uCounter: k('countershade', 40), uSocks: k('socks'), uBlaze: k('blaze'), uChestW: k('chestPatch'), uTailTip: k('tailTip'), uMask: k('mask'), uEarTips: k('earTips'), uLegDark: k('legDark'), uGray: k('gray'),
    uShine: k('furShine', 35), uMouthOpen: k('mouthOpen'), uHs: M.Hs || M.H, uh: M.h, uEyeRad: M.eyeRadius,
    uNoseP: v3(M.noseTip), uO: v3(M.O), uEyeL: v3(M.eyeL), uEyeR: v3(M.eyeR), uHeadC: v3(M.headCenter), uMouth: v3(M.mouth),
    uChestP: new THREE.Vector3(0, (M.chestY || 0) * 0.55 + (M.withersY || M.H) * 0.45, M.zFront || 0),
  });
  return u;
}
const PATTERN_IDS = { solid: 0, stripes: 1, checks: 2, dots: 3, camo: 4 };
const GARMENT_IDS = { tshirt: 0, longsleeve: 1, tank: 2, sweater: 3, hoodie: 4, shirt: 5, dress: 6, pants: 7, jeans: 8, shorts: 9, leggings: 10, skirt: 11 };
/** Uniform values for painting a garment. */
export function clothSettings(p, M, piece) {
  const isTop = piece.name === 'top' || piece.name === 'dress';
  return {
    uPattern: isTop ? PATTERN_IDS[p.topPattern] || 0 : 0, uFabric: piece.fabric, uGarment: GARMENT_IDS[piece.garment] ?? 0, uH: M.H, uHipY: M.hipY, uWaistY: M.waistY, uChestY: M.chestY, uKneeY: M.kneeY ?? M.hipY * 0.55, uAnkY: M.ankleY ?? 0.08 * M.H,
    uC1: lin(isTop ? p.topColor : p.bottomColor), uC2: lin(isTop ? p.topColor2 : p.bottomColor), uNeckB: v3(M.neckBase),
  };
}
