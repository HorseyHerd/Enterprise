// Enterprise Texture: shader building blocks shared by materials, mask generators, painting and baking.
// Everything works in the model's own space (3D noise has no seams), and flat patterns (bricks, planks,
// weave) are laid on from three sides and blended, so nothing stretches across the texture layout's seams.

export const GLSL_COMMON = /* glsl */`
#define PI 3.14159265359
struct Surf { vec3 color; float rough; float metal; float height; vec3 emit; float alpha; };
struct MeshS { vec3 pos; vec3 pos01; vec3 nrm; float ao; float curv; float thick; float island; float part; float cov; };

uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 hash33i(ivec3 c) { return vec3(pcg3d(uvec3(c + ivec3(65536)))) * (1.0 / 4294967295.0); }
vec3 hash33(vec3 p) { return hash33i(ivec3(floor(p))); }
float hash13(vec3 p) { return hash33(p).x; }
vec2 hash22(vec2 p) { return hash33(vec3(p, 17.0)).xy; }
float hash12(vec2 p) { return hash33(vec3(p, 41.0)).x; }

// Gradient noise in 3D, about -1..1.
vec3 grad3(ivec3 c) { vec3 h = hash33i(c) * 2.0 - 1.0; return h / max(length(h), 1e-4); }
float gnoise(vec3 p) {
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = dot(grad3(i), f);
  float n100 = dot(grad3(i + ivec3(1, 0, 0)), f - vec3(1, 0, 0));
  float n010 = dot(grad3(i + ivec3(0, 1, 0)), f - vec3(0, 1, 0));
  float n110 = dot(grad3(i + ivec3(1, 1, 0)), f - vec3(1, 1, 0));
  float n001 = dot(grad3(i + ivec3(0, 0, 1)), f - vec3(0, 0, 1));
  float n101 = dot(grad3(i + ivec3(1, 0, 1)), f - vec3(1, 0, 1));
  float n011 = dot(grad3(i + ivec3(0, 1, 1)), f - vec3(0, 1, 1));
  float n111 = dot(grad3(i + ivec3(1, 1, 1)), f - vec3(1, 1, 1));
  return 1.7 * mix(mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y), mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y), u.z);
}
const mat3 ROT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
// Layers of noise, finer and fainter each time: about -1..1.
float fbm(vec3 p, int oct) {
  float a = 0.5, s = 0.0, t = 0.0;
  for (int i = 0; i < 8; i++) { if (i >= oct) break; s += a * gnoise(p); t += a; p = ROT * p * 2.02 + vec3(11.3, 5.7, 2.9); a *= 0.5; }
  return s / t;
}
// Sharp ridges (cracks, veins, flaky rust): 0..1.
float ridged(vec3 p, int oct) {
  float a = 0.5, s = 0.0, t = 0.0;
  for (int i = 0; i < 8; i++) { if (i >= oct) break; float n = 1.0 - abs(gnoise(p)); s += a * n * n; t += a; p = ROT * p * 2.02 + vec3(3.1, 7.7, 1.3); a *= 0.5; }
  return s / t;
}
// Cells: distance to the nearest and second nearest point, and the nearest point's own random value.
vec3 cells(vec3 p, out vec3 rid) {
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p); float d1 = 8.0, d2 = 8.0; rid = vec3(0.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec3 g = ivec3(x, y, z); vec3 o = hash33i(i + g); vec3 r = vec3(g) + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; rid = hash33i(i + g + ivec3(91, 37, 53)); } else if (d < d2) d2 = d;
  }
  return vec3(sqrt(d1), sqrt(d2), 0.0);
}
float cellsF1(vec3 p) { vec3 r; return cells(p, r).x; }
// Round spots of different sizes, about "keep" of the cells holding one: 0..1, soft-edged.
float spotsField(vec3 p, float keep, float rmin, float rmax, float soft) {
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p); float v = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec3 g = ivec3(x, y, z); vec3 h = hash33i(i + g + ivec3(17, 59, 113)); if (h.x > keep) continue;
    vec3 o = hash33i(i + g) * 0.7 + 0.15; float r = mix(rmin, rmax, h.y); float d = length(vec3(g) + o - f);
    v = max(v, 1.0 - smoothstep(r * (1.0 - soft), r, d));
  }
  return v;
}
float cellEdge(vec3 p) { vec3 r; vec3 c = cells(p, r); return c.y - c.x; }

// Flat patterns (u, v in pattern units). Each returns a height 0..1 and an id for per-piece color.
float bricks(vec2 uv, vec2 size, float gap, float bevel, out vec2 id) {
  vec2 q = uv / size; float row = floor(q.y); q.x += mod(row, 2.0) * 0.5;
  id = vec2(floor(q.x), row); vec2 f = fract(q) * size;
  vec2 d = min(f, size - f); float m = min(d.x, d.y);
  return smoothstep(gap * 0.5, gap * 0.5 + bevel, m);
}
float grid(vec2 uv, vec2 size, float gap, float bevel, out vec2 id) {
  vec2 q = uv / size; id = floor(q); vec2 f = fract(q) * size;
  vec2 d = min(f, size - f); float m = min(d.x, d.y);
  return smoothstep(gap * 0.5, gap * 0.5 + bevel, m);
}
float planks(vec2 uv, float width, float len, float gap, out vec2 id) {
  float col = floor(uv.x / width); float off = hash12(vec2(col, 3.0)) * len;
  float row = floor((uv.y + off) / len); id = vec2(col, row);
  vec2 f = vec2(fract(uv.x / width) * width, fract((uv.y + off) / len) * len);
  float m = min(min(f.x, width - f.x), min(f.y, len - f.y) * 3.0);
  return smoothstep(gap * 0.5, gap * 0.5 + gap, m);
}
float weave(vec2 uv, out float dir) {
  vec2 c = floor(uv); vec2 f = fract(uv); float odd = mod(c.x + c.y, 2.0);
  float across = odd < 0.5 ? f.y : f.x; dir = odd;
  float thread = sin(across * PI); float along = odd < 0.5 ? f.x : f.y;
  return thread * (0.75 + 0.25 * sin(along * PI));
}
float twill(vec2 uv, out float dir) {
  vec2 c = floor(uv); vec2 f = fract(uv); float k = mod(c.x + c.y * 2.0, 4.0); dir = k < 2.0 ? 0.0 : 1.0;
  float across = dir < 0.5 ? f.y : f.x; return sin(across * PI) * 0.9 + 0.1;
}
// Thin straight scratches in random directions: 0..1.
float scratchField(vec3 p, float density, float len) {
  float s = 0.0;
  for (int k = 0; k < 3; k++) {
    vec3 q = p * density + vec3(float(k) * 7.31); ivec3 i = ivec3(floor(q)); vec3 f = fract(q);
    vec3 h = hash33i(i); vec3 dir = normalize(hash33i(i + ivec3(5, 9, 2)) * 2.0 - 1.0);
    vec3 c = h; vec3 d = f - c; float t = clamp(dot(d, dir), -len, len); float dist = length(d - dir * t);
    float w = 0.012 + 0.02 * h.z; s = max(s, (1.0 - smoothstep(0.0, w, dist)) * step(0.55, hash33i(i + ivec3(3, 1, 7)).x));
  }
  return s;
}
// Long streaks running down (rain, drips): 0..1.
float streaks(vec3 p, float scale) {
  vec3 q = vec3(p.x * scale * 6.0, p.y * scale * 0.4, p.z * scale * 6.0);
  return smoothstep(0.1, 0.9, fbm(q, 4) * 0.5 + 0.5);
}

vec3 triWeights(vec3 n) { vec3 w = pow(abs(n), vec3(4.0)); return w / max(w.x + w.y + w.z, 1e-5); }
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSRGB(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0); vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r)); float d = q.x - min(q.w, q.y); float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 hsv2rgb(vec3 c) { vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0); return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }
// Nudges a color's lightness and hue a little (for per-piece variation).
vec3 vary(vec3 c, vec3 r, float amount) { vec3 h = rgb2hsv(c); h.x = fract(h.x + (r.x - 0.5) * 0.04 * amount); h.y = clamp(h.y * (1.0 + (r.y - 0.5) * 0.5 * amount), 0.0, 1.0); h.z = clamp(h.z * (1.0 + (r.z - 0.5) * 0.6 * amount), 0.0, 1.0); return hsv2rgb(h); }
Surf surfMix(Surf a, Surf b, float t) { Surf o; o.color = mix(a.color, b.color, t); o.rough = mix(a.rough, b.rough, t); o.metal = mix(a.metal, b.metal, t); o.height = mix(a.height, b.height, t); o.emit = mix(a.emit, b.emit, t); o.alpha = mix(a.alpha, b.alpha, t); return o; }
Surf surf3(Surf a, Surf b, Surf c, vec3 w) { Surf o; o.color = a.color * w.x + b.color * w.y + c.color * w.z; o.rough = a.rough * w.x + b.rough * w.y + c.rough * w.z; o.metal = a.metal * w.x + b.metal * w.y + c.metal * w.z; o.height = a.height * w.x + b.height * w.y + c.height * w.z; o.emit = a.emit * w.x + b.emit * w.y + c.emit * w.z; o.alpha = a.alpha * w.x + b.alpha * w.y + c.alpha * w.z; return o; }
Surf surfOf(vec3 color, float rough, float metal, float height) { Surf s; s.color = color; s.rough = rough; s.metal = metal; s.height = height; s.emit = vec3(0.0); s.alpha = 1.0; return s; }
`;

/** A full-screen pass: the vertex shader every texture-space pass uses (GLSL 3). */
export const QUAD_VERT = /* glsl */`
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
