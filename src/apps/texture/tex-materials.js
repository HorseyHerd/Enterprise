// Enterprise Texture: the library. Materials are small shaders that fill every channel at once (steel, rust,
// wood, leather...). Mask generators decide where a layer shows from the model's baked maps (worn edges, dirt in
// creases, dust on top) and noise. Adjustments change what is under them. Smart materials are ready-made layer
// groups built from these, that follow the shape of whatever model they are dropped on.
// In shader text, $name stands for the setting called name (each use gets its own copy of the settings).

const C = (id, label, def) => ({ id, label, type: 'color', def });
const N = (id, label, def, min = 0, max = 1, step = 0.01) => ({ id, label, type: 'num', def, min, max, step });
const S = (id, label, def, options) => ({ id, label, type: 'choice', def, options });

/** Shared material helpers (no settings of their own). */
export const MATERIAL_LIB = /* glsl */`
Surf polishedMetal(vec3 p, vec3 c, float r, float marks) {
  float fine = fbm(p * 16.0, 4) * 0.5 + 0.5; float smudge = fbm(p * 2.5 + 3.0, 3) * 0.5 + 0.5;
  float rr = r + (fine - 0.5) * 0.12 * marks + (smudge - 0.5) * 0.18 * marks;
  return surfOf(c * (0.94 + 0.08 * smudge), clamp(rr, 0.02, 1.0), 1.0, (fine - 0.5) * 0.015 * marks);
}
`;

export const MATERIALS = [
  /* ---------- metals ---------- */
  { id: 'steel', label: 'Steel', group: 'Metal', swatch: ['#c3c6ca', '#8d9196'],
    params: [C('color', 'Color', '#c2c5c9'), N('rough', 'Roughness', 0.3), N('brushed', 'Brushed', 0.35), N('marks', 'Marks', 0.5)],
    glsl: `
      float br = fbm(vec3(p.x * 1.5, p.y * 220.0, p.z * 220.0), 3) * 0.5 + 0.5;
      float fine = fbm(p * 14.0, 4) * 0.5 + 0.5; float smudge = fbm(p * 2.0 + 5.0, 3) * 0.5 + 0.5;
      float v = mix(fine, br, $brushed);
      float r = $rough + (v - 0.5) * 0.3 * max($brushed, 0.3) + (smudge - 0.5) * 0.2 * $marks;
      return surfOf($color * (0.9 + 0.12 * v), clamp(r, 0.03, 1.0), 1.0, (v - 0.5) * 0.03);` },
  { id: 'iron', label: 'Cast iron', group: 'Metal', swatch: ['#7d8084', '#4f5256'],
    params: [C('color', 'Color', '#8c8f93'), N('rough', 'Roughness', 0.62), N('pits', 'Pits', 0.5)],
    glsl: `
      float n = fbm(p * 6.0, 5) * 0.5 + 0.5;
      float pits = 1.0 - smoothstep(0.0, 0.22, cellsF1(p * 26.0));
      pits *= step(0.45, hash13(floor(p * 26.0) + 3.0));
      vec3 c = $color * (0.72 + 0.36 * n) * (1.0 - pits * 0.4 * $pits);
      return surfOf(c, clamp($rough + (n - 0.5) * 0.25 + pits * 0.15 * $pits, 0.05, 1.0), 1.0, n * 0.12 - pits * 0.5 * $pits);` },
  { id: 'aluminium', label: 'Aluminium', group: 'Metal', swatch: ['#e9ebed', '#b9bcc0'],
    params: [C('color', 'Color', '#e8eaec'), N('rough', 'Roughness', 0.35), N('marks', 'Marks', 0.4)],
    glsl: `return polishedMetal(p, $color, $rough, $marks);` },
  { id: 'chrome', label: 'Chrome', group: 'Metal', swatch: ['#f4f5f6', '#9a9da2'],
    params: [C('color', 'Color', '#d4d6d8'), N('rough', 'Roughness', 0.06), N('marks', 'Marks', 0.15)],
    glsl: `return polishedMetal(p, $color, $rough, $marks);` },
  { id: 'gold', label: 'Gold', group: 'Metal', swatch: ['#ffe49d', '#c9a24a'],
    params: [C('color', 'Color', '#ffe29b'), N('rough', 'Roughness', 0.22), N('marks', 'Marks', 0.35)],
    glsl: `return polishedMetal(p, $color, $rough, $marks);` },
  { id: 'copper', label: 'Copper', group: 'Metal', swatch: ['#f6c3ad', '#b8735a'],
    params: [C('color', 'Color', '#f2bfa8'), N('rough', 'Roughness', 0.28), N('marks', 'Marks', 0.4)],
    glsl: `return polishedMetal(p, $color, $rough, $marks);` },
  { id: 'brass', label: 'Brass', group: 'Metal', swatch: ['#f5e4ae', '#b8a060'],
    params: [C('color', 'Color', '#efdca2'), N('rough', 'Roughness', 0.26), N('marks', 'Marks', 0.4)],
    glsl: `return polishedMetal(p, $color, $rough, $marks);` },
  { id: 'bronze', label: 'Bronze', group: 'Metal', swatch: ['#e1b58a', '#9a6e45'],
    params: [C('color', 'Color', '#d9aa7e'), N('rough', 'Roughness', 0.34), N('marks', 'Marks', 0.5)],
    glsl: `return polishedMetal(p, $color, $rough, $marks);` },
  { id: 'rust', label: 'Rust', group: 'Metal', swatch: ['#9b4a1e', '#4a2614'],
    params: [C('light', 'Light rust', '#b5602a'), C('dark', 'Dark rust', '#4a2412'), C('orange', 'Fresh rust', '#d0702c'), N('rough', 'Roughness', 0.82), N('flakes', 'Flakes', 0.6)],
    glsl: `
      float n = fbm(p * 5.0, 6) * 0.5 + 0.5; float fl = ridged(p * 9.0, 5);
      float spots = smoothstep(0.4, 0.8, fbm(p * 2.5 + 7.0, 4) * 0.5 + 0.5);
      vec3 c = mix($dark, $light, smoothstep(0.2, 0.8, n)); c = mix(c, $orange, spots * 0.55);
      c *= 0.85 + 0.3 * fl * $flakes;
      return surfOf(c, clamp($rough + (n - 0.5) * 0.2, 0.35, 1.0), 0.0, ((fl * $flakes) + n * 0.5 - 0.6) * 0.7);` },
  { id: 'painted', label: 'Painted metal', group: 'Metal', swatch: ['#2f6db5', '#204d82'],
    params: [C('color', 'Paint color', '#2f6db5'), N('rough', 'Roughness', 0.38), N('peel', 'Orange peel', 0.5)],
    glsl: `
      float peel = fbm(p * 45.0, 3) * 0.5 + 0.5; float tone = fbm(p * 3.0, 3);
      return surfOf($color * (0.97 + 0.05 * tone), clamp($rough + (peel - 0.5) * 0.08, 0.04, 1.0), 0.0, (peel - 0.5) * 0.05 * $peel);` },
  { id: 'carpaint', label: 'Car paint', group: 'Metal', swatch: ['#a3141c', '#5c0a0f'],
    params: [C('color', 'Paint color', '#a3141c'), N('rough', 'Roughness', 0.2), N('flakes', 'Metal flakes', 0.6)],
    glsl: `
      vec3 rid; vec3 ce = cells(p * 380.0, rid);
      float flake = smoothstep(0.38, 0.0, ce.x) * step(0.45, rid.x) * $flakes;
      vec3 c = mix($color, min($color * 1.7 + 0.06, vec3(1.0)), flake);
      return surfOf(c, clamp($rough - flake * 0.12, 0.02, 1.0), mix(0.3, 0.85, flake), 0.0);` },
  { id: 'patina', label: 'Green patina', group: 'Metal', swatch: ['#5fa58c', '#2f6b5a'],
    params: [C('light', 'Light', '#7cc0a4'), C('dark', 'Dark', '#2e6656'), N('rough', 'Roughness', 0.78)],
    glsl: `
      float n = fbm(p * 7.0, 5) * 0.5 + 0.5; float crust = ridged(p * 14.0, 4);
      vec3 c = mix($dark, $light, smoothstep(0.25, 0.85, n * 0.7 + crust * 0.4));
      return surfOf(c, clamp($rough + (n - 0.5) * 0.15, 0.3, 1.0), 0.0, (crust - 0.5) * 0.35);` },

  /* ---------- hard surfaces ---------- */
  { id: 'plastic', label: 'Plastic', group: 'Hard surfaces', swatch: ['#e8e2d6', '#b9b2a6'],
    params: [C('color', 'Color', '#e3ddd1'), N('rough', 'Roughness', 0.42), N('grain', 'Grain', 0.3)],
    glsl: `
      float n = fbm(p * 60.0, 3) * 0.5 + 0.5;
      return surfOf($color * (0.97 + 0.05 * n), clamp($rough + (n - 0.5) * 0.12 * $grain, 0.03, 1.0), 0.0, (n - 0.5) * 0.1 * $grain);` },
  { id: 'rubber', label: 'Rubber', group: 'Hard surfaces', swatch: ['#2b2b2d', '#151516'],
    params: [C('color', 'Color', '#2a2a2c'), N('rough', 'Roughness', 0.86), N('grain', 'Grain', 0.5)],
    glsl: `
      float n = fbm(p * 90.0, 3) * 0.5 + 0.5; float m = fbm(p * 4.0, 3) * 0.5 + 0.5;
      return surfOf($color * (0.9 + 0.2 * m), clamp($rough + (n - 0.5) * 0.1, 0.3, 1.0), 0.0, (n - 0.5) * 0.12 * $grain);` },
  { id: 'tiles', label: 'Ceramic tiles', group: 'Hard surfaces', swatch: ['#e9ecee', '#9aa3a8'],
    params: [C('color', 'Tile color', '#e6eaec'), C('grout', 'Grout color', '#8d8f8c'), N('size', 'Tile size (m)', 0.2, 0.02, 2), N('gap', 'Grout width', 0.08, 0, 0.4), N('vary', 'Variation', 0.3)],
    lib: `
      Surf tilesPlane$(vec2 uv) {
        vec2 id; float t = grid(uv, vec2($size), $size * $gap, $size * 0.04, id); vec3 r = hash33(vec3(id, 7.0));
        vec3 c = mix($grout, vary($color, r, $vary), t);
        return surfOf(c, mix(0.85, 0.12 + r.x * 0.08, t), 0.0, t * 0.5 - 0.25);
      }`,
    glsl: `vec3 w = triWeights(N); return surf3(tilesPlane$(p.zy), tilesPlane$(p.xz), tilesPlane$(p.xy), w);` },
  { id: 'concrete', label: 'Concrete', group: 'Hard surfaces', swatch: ['#a9a59d', '#77736c'],
    params: [C('color', 'Color', '#a7a39b'), N('rough', 'Roughness', 0.88), N('pits', 'Pits', 0.5), N('stains', 'Stains', 0.4)],
    glsl: `
      float n = fbm(p * 8.0, 5) * 0.5 + 0.5; float st = fbm(p * 1.2 + 9.0, 4) * 0.5 + 0.5;
      float pits = (1.0 - smoothstep(0.0, 0.18, cellsF1(p * 40.0))) * step(0.6, hash13(floor(p * 40.0) + 1.0));
      vec3 c = $color * (0.82 + 0.3 * n) * (1.0 - (st - 0.5) * 0.4 * $stains) * (1.0 - pits * 0.35);
      return surfOf(c, clamp($rough + (n - 0.5) * 0.1, 0.4, 1.0), 0.0, (n - 0.5) * 0.25 - pits * 0.6 * $pits);` },
  { id: 'stone', label: 'Stone', group: 'Hard surfaces', swatch: ['#8b8780', '#55524d'],
    params: [C('light', 'Light', '#9c978e'), C('dark', 'Dark', '#5a5650'), N('rough', 'Roughness', 0.8), N('cracks', 'Cracks', 0.5)],
    glsl: `
      float n = fbm(p * 3.0, 6) * 0.5 + 0.5; float e = cellEdge(p * 2.2);
      float crack = (1.0 - smoothstep(0.0, 0.06, e)) * $cracks;
      vec3 c = mix($dark, $light, smoothstep(0.25, 0.8, n)) * (1.0 - crack * 0.5);
      return surfOf(c, clamp($rough + (n - 0.5) * 0.15, 0.3, 1.0), 0.0, (n - 0.5) * 0.8 - crack * 0.6);` },
  { id: 'marble', label: 'Marble', group: 'Hard surfaces', swatch: ['#f1efea', '#9b968c'],
    params: [C('color', 'Color', '#efece6'), C('veins', 'Veins', '#8a857c'), N('rough', 'Roughness', 0.14), N('amount', 'Veins amount', 0.5)],
    glsl: `
      float t = p.x * 2.0 + p.y * 1.3 + fbm(p * 1.6, 6) * 3.5;
      float v = pow(1.0 - abs(sin(t * PI)), 10.0) * $amount + ridged(p * 4.0, 4) * 0.25 * $amount;
      vec3 c = mix($color, $veins, clamp(v, 0.0, 1.0));
      return surfOf(c, clamp($rough + v * 0.1, 0.02, 1.0), 0.0, -v * 0.05);` },
  { id: 'bricks', label: 'Bricks', group: 'Hard surfaces', swatch: ['#9c4a34', '#b9b2a2'],
    params: [C('color', 'Brick color', '#9a4a34'), C('mortar', 'Mortar color', '#b8b0a0'), N('width', 'Brick width (m)', 0.24, 0.05, 2), N('gap', 'Mortar width', 0.06, 0, 0.3), N('vary', 'Variation', 0.6)],
    lib: `
      Surf bricksPlane$(vec2 uv, vec3 p) {
        vec2 id; vec2 sz = vec2($width, $width * 0.33); float t = bricks(uv, sz, $width * $gap, $width * 0.03, id);
        vec3 r = hash33(vec3(id, 3.0)); float n = fbm(p * 30.0, 3) * 0.5 + 0.5;
        vec3 c = mix($mortar * (0.85 + 0.3 * n), vary($color, r, $vary) * (0.85 + 0.3 * n), t);
        return surfOf(c, mix(0.95, 0.82, t), 0.0, t * 0.6 - 0.3 + (n - 0.5) * 0.1 * t);
      }`,
    glsl: `vec3 w = triWeights(N); return surf3(bricksPlane$(p.zy, p), bricksPlane$(p.xz, p), bricksPlane$(p.xy, p), w);` },

  /* ---------- wood and natural ---------- */
  { id: 'wood', label: 'Wood', group: 'Wood and natural', swatch: ['#a8743f', '#6b4222'],
    params: [C('light', 'Light', '#b07a43'), C('dark', 'Dark', '#6a4021'), N('rough', 'Roughness', 0.55), N('rings', 'Rings', 0.5), S('axis', 'Grain runs along', 'y', ['x', 'y', 'z'])],
    glsl: `
      vec3 q = $axis < 0.5 ? p.yzx : ($axis < 1.5 ? p.xzy : p);
      float r = length(q.xy * vec2(1.0, 1.4)) * 18.0 * (0.5 + $rings) + fbm(q * vec3(2.0, 2.0, 0.3), 4) * 2.0;
      float ring = smoothstep(0.0, 1.0, abs(fract(r) * 2.0 - 1.0));
      float grain = fbm(q * vec3(60.0, 60.0, 2.0), 3) * 0.5 + 0.5;
      vec3 c = mix($dark, $light, ring * 0.7 + grain * 0.3);
      return surfOf(c, clamp($rough + (1.0 - ring) * 0.1, 0.1, 1.0), 0.0, (ring - 0.5) * 0.15 + (grain - 0.5) * 0.1);` },
  { id: 'planks', label: 'Wood planks', group: 'Wood and natural', swatch: ['#9c6b3c', '#5a3a1e'],
    params: [C('light', 'Light', '#a8743f'), C('dark', 'Dark', '#5e3c1f'), N('width', 'Plank width (m)', 0.15, 0.03, 1), N('gap', 'Gaps', 0.06, 0, 0.3), N('vary', 'Variation', 0.6)],
    lib: `
      Surf planksPlane$(vec2 uv) {
        vec2 id; float t = planks(uv, $width, $width * 8.0, $width * $gap, id); vec3 r = hash33(vec3(id, 5.0));
        float g = fbm(vec3(uv.x * 90.0 + r.x * 10.0, uv.y * 4.0, r.y * 10.0), 4) * 0.5 + 0.5;
        float knots = 1.0 - smoothstep(0.0, 0.06, cellsF1(vec3(uv * vec2(6.0, 1.5), r.z * 9.0)));
        vec3 c = mix($dark, vary($light, r, $vary), g) * (1.0 - knots * 0.4);
        return surfOf(c * mix(0.35, 1.0, t), mix(0.9, 0.55, t), 0.0, t * 0.5 - 0.25 + (g - 0.5) * 0.08);
      }`,
    glsl: `vec3 w = triWeights(N); return surf3(planksPlane$(p.zy), planksPlane$(p.xz), planksPlane$(p.xy), w);` },
  { id: 'leather', label: 'Leather', group: 'Wood and natural', swatch: ['#6b3f24', '#3d2414'],
    params: [C('color', 'Color', '#6a3e23'), N('rough', 'Roughness', 0.58), N('grain', 'Grain', 0.6)],
    glsl: `
      vec3 rid; vec3 ce = cells(p * 90.0, rid); float g = smoothstep(0.0, 0.5, ce.y - ce.x);
      float m = fbm(p * 5.0, 4) * 0.5 + 0.5;
      vec3 c = $color * (0.78 + 0.35 * m) * (0.9 + 0.1 * g);
      return surfOf(c, clamp($rough - (m - 0.5) * 0.2 + (1.0 - g) * 0.1, 0.2, 1.0), 0.0, (g - 0.5) * 0.3 * $grain);` },
  { id: 'fabric', label: 'Woven fabric', group: 'Wood and natural', swatch: ['#3b5a7a', '#24384d'],
    params: [C('color', 'Color', '#3b5a7a'), N('rough', 'Roughness', 0.9), N('weave', 'Thread size (mm)', 1.2, 0.2, 10, 0.1)],
    lib: `
      Surf weavePlane$(vec2 uv) {
        float dir; float t = weave(uv / ($weave * 0.002), dir);
        float fuzz = fbm(vec3(uv * 900.0, dir * 3.0), 3) * 0.5 + 0.5;
        return surfOf($color * (0.7 + 0.35 * t + 0.08 * fuzz) * (dir > 0.5 ? 1.0 : 0.92), clamp($rough + (fuzz - 0.5) * 0.08, 0.4, 1.0), 0.0, t * 0.6 - 0.3);
      }`,
    glsl: `vec3 w = triWeights(N); return surf3(weavePlane$(p.zy), weavePlane$(p.xz), weavePlane$(p.xy), w);` },
  { id: 'carbon', label: 'Carbon fiber', group: 'Hard surfaces', swatch: ['#2a2c30', '#0f1012'],
    params: [C('color', 'Color', '#2c2e33'), N('rough', 'Roughness', 0.22), N('weave', 'Weave size (mm)', 3, 0.5, 20, 0.1)],
    lib: `
      Surf twillPlane$(vec2 uv) {
        float dir; float t = twill(uv / ($weave * 0.001), dir);
        return surfOf($color * (0.45 + 0.75 * t * (dir > 0.5 ? 1.0 : 0.65)), $rough, 0.0, t * 0.15);
      }`,
    glsl: `vec3 w = triWeights(N); return surf3(twillPlane$(p.zy), twillPlane$(p.xz), twillPlane$(p.xy), w);` },
  { id: 'scales', label: 'Scales', group: 'Wood and natural', swatch: ['#4f6b3a', '#2a3a20'],
    params: [C('color', 'Color', '#56733f'), C('edge', 'Edge color', '#2a3720'), N('size', 'Scale size (cm)', 1.5, 0.2, 20, 0.1), N('rough', 'Roughness', 0.45)],
    glsl: `
      vec3 rid; vec3 ce = cells(p / ($size * 0.01), rid); float e = smoothstep(0.0, 0.35, ce.y - ce.x);
      vec3 c = mix($edge, vary($color, rid, 0.6), e);
      return surfOf(c, clamp($rough + (1.0 - e) * 0.3, 0.1, 1.0), 0.0, e * 0.7 - 0.35 + (1.0 - ce.x) * 0.2);` },
  { id: 'ground', label: 'Dirt', group: 'Wood and natural', swatch: ['#6b5138', '#3e2f22'],
    params: [C('light', 'Light', '#7a5e40'), C('dark', 'Dark', '#3c2d20'), N('rough', 'Roughness', 0.95), N('bumps', 'Bumps', 0.6)],
    glsl: `
      float n = fbm(p * 6.0, 6) * 0.5 + 0.5; float g = fbm(p * 40.0, 3) * 0.5 + 0.5;
      vec3 c = mix($dark, $light, smoothstep(0.2, 0.8, n * 0.7 + g * 0.3));
      return surfOf(c, clamp($rough - (1.0 - n) * 0.1, 0.4, 1.0), 0.0, (n * 0.7 + g * 0.3 - 0.5) * 0.8 * $bumps);` },
  { id: 'mud', label: 'Wet mud', group: 'Wood and natural', swatch: ['#4a3828', '#2a1f16'],
    params: [C('color', 'Color', '#4b3929'), N('wet', 'Wetness', 0.6), N('bumps', 'Bumps', 0.5)],
    glsl: `
      float n = fbm(p * 5.0, 5) * 0.5 + 0.5; float puddle = smoothstep(0.55, 0.7, fbm(p * 2.0 + 4.0, 4) * 0.5 + 0.5) * $wet;
      vec3 c = $color * (0.75 + 0.4 * n) * (1.0 - puddle * 0.35);
      return surfOf(c, clamp(0.85 - $wet * 0.45 - puddle * 0.4, 0.04, 1.0), 0.0, (n - 0.5) * 0.6 * $bumps * (1.0 - puddle));` },
  { id: 'sand', label: 'Sand', group: 'Wood and natural', swatch: ['#d8c59a', '#a89068'],
    params: [C('color', 'Color', '#d6c398'), N('rough', 'Roughness', 0.92), N('ripples', 'Ripples', 0.4)],
    glsl: `
      float grains = hash13(floor(p * 900.0)); float n = fbm(p * 4.0, 4) * 0.5 + 0.5;
      float rip = sin((p.x + fbm(p * 1.5, 3) * 0.4) * 40.0) * 0.5 + 0.5;
      vec3 c = $color * (0.85 + 0.2 * n + 0.08 * grains);
      return surfOf(c, $rough, 0.0, (rip - 0.5) * 0.3 * $ripples + (grains - 0.5) * 0.08);` },
  { id: 'snow', label: 'Snow', group: 'Wood and natural', swatch: ['#f6f8fb', '#cfd8e3'],
    params: [C('color', 'Color', '#f4f7fb'), N('rough', 'Roughness', 0.7), N('sparkle', 'Sparkle', 0.4)],
    glsl: `
      float n = fbm(p * 3.0, 5) * 0.5 + 0.5; float sp = step(0.985, hash13(floor(p * 700.0))) * $sparkle;
      return surfOf($color * (0.9 + 0.1 * n), clamp($rough - sp * 0.6, 0.05, 1.0), 0.0, (n - 0.5) * 0.5);` },
  { id: 'moss', label: 'Moss', group: 'Wood and natural', swatch: ['#5d7a2c', '#334518'],
    params: [C('light', 'Light', '#6f8f33'), C('dark', 'Dark', '#2f4316'), N('rough', 'Roughness', 0.95), N('fluff', 'Fluff', 0.6)],
    glsl: `
      float n = fbm(p * 9.0, 5) * 0.5 + 0.5; float f = fbm(p * 120.0, 3) * 0.5 + 0.5;
      vec3 c = mix($dark, $light, n * 0.7 + f * 0.3);
      return surfOf(c, $rough, 0.0, (n * 0.6 + f * 0.4 - 0.5) * 0.6 * $fluff);` },
  { id: 'dust', label: 'Dust', group: 'Wood and natural', swatch: ['#b9b0a2', '#8f877a'],
    params: [C('color', 'Color', '#b6ad9f'), N('rough', 'Roughness', 0.98)],
    glsl: `float n = fbm(p * 20.0, 4) * 0.5 + 0.5; return surfOf($color * (0.9 + 0.15 * n), $rough, 0.0, 0.0);` },

  /* ---------- special ---------- */
  { id: 'paint', label: 'Flat paint', group: 'Special', swatch: ['#d9d4c7', '#a8a397'],
    params: [C('color', 'Color', '#d8d3c6'), N('rough', 'Roughness', 0.6)],
    glsl: `float n = fbm(p * 25.0, 3) * 0.5 + 0.5; return surfOf($color, clamp($rough + (n - 0.5) * 0.06, 0.02, 1.0), 0.0, (n - 0.5) * 0.02);` },
  { id: 'glow', label: 'Glowing', group: 'Special', swatch: ['#7fe3ff', '#1a8fb3'],
    params: [C('color', 'Color', '#222428'), C('glow', 'Glow color', '#5fd6ff'), N('strength', 'Strength', 1, 0, 1), N('rough', 'Roughness', 0.3)],
    glsl: `Surf s = surfOf($color, $rough, 0.0, 0.0); s.emit = $glow * $strength; return s;` },
];
export const materialById = (id) => MATERIALS.find((m) => m.id === id) || null;
export const MATERIAL_GROUPS = [...new Set(MATERIALS.map((m) => m.group))];

/* ============================== mask generators ============================== */
const NOISE_TYPES = ['clouds', 'cells', 'spots', 'scratches', 'streaks', 'speckles', 'cracks'];
export const GENERATORS = [
  { id: 'edges', label: 'Worn edges', icon: 'square-dashed', hint: 'Where the shape sticks out: edges and corners that get rubbed and chipped.',
    params: [N('amount', 'Amount', 0.5), N('sharp', 'Sharpness', 0.6), N('breakup', 'Break-up', 0.5), N('scale', 'Break-up size', 1, 0.1, 10, 0.1)],
    glsl: `
      float b = fbm(ms.pos * 9.0 / $scale, 5) * 0.5 + 0.5;
      float v = ms.curv + (b - 0.5) * $breakup * 1.2;
      float t = 1.0 - $amount; float w = mix(0.4, 0.02, $sharp);
      return smoothstep(t, t + w, v);` },
  { id: 'dirt', label: 'Dirt in creases', icon: 'brush-cleaning', hint: 'Where dirt collects: creases, corners and shadowed gaps.',
    params: [N('amount', 'Amount', 0.5), N('sharp', 'Sharpness', 0.4), N('shadows', 'Shadowed areas', 0.6), N('breakup', 'Break-up', 0.4), N('scale', 'Break-up size', 1, 0.1, 10, 0.1)],
    glsl: `
      float b = fbm(ms.pos * 7.0 / $scale + 3.0, 5) * 0.5 + 0.5;
      float v = max(-ms.curv, 0.0) * 1.4 + (1.0 - ms.ao) * $shadows * 1.4 + (b - 0.5) * $breakup;
      float t = 1.0 - $amount; float w = mix(0.5, 0.03, $sharp);
      return smoothstep(t, t + w, v);` },
  { id: 'ao', label: 'Shadowed areas', icon: 'cloud', hint: 'Places little light reaches (from the baked ambient occlusion).',
    params: [N('amount', 'Amount', 0.5), N('sharp', 'Sharpness', 0.3)],
    glsl: `float t = 1.0 - $amount; float w = mix(0.6, 0.03, $sharp); return smoothstep(t, t + w, 1.0 - ms.ao);` },
  { id: 'up', label: 'Facing up', icon: 'arrow-up-to-line', hint: 'Surfaces that face the sky: dust, snow, bird mess.',
    params: [N('amount', 'Amount', 0.5), N('sharp', 'Sharpness', 0.5), N('breakup', 'Break-up', 0.3), S('dir', 'Facing', 'up', ['up', 'down', 'front', 'back', 'left', 'right'])],
    glsl: `
      vec3 d = $dir < 0.5 ? vec3(0, 1, 0) : $dir < 1.5 ? vec3(0, -1, 0) : $dir < 2.5 ? vec3(0, 0, 1) : $dir < 3.5 ? vec3(0, 0, -1) : $dir < 4.5 ? vec3(-1, 0, 0) : vec3(1, 0, 0);
      float b = fbm(ms.pos * 6.0 + 11.0, 4) * 0.5 + 0.5;
      float v = dot(normalize(ms.nrm), d) + (b - 0.5) * $breakup;
      float t = 1.0 - $amount * 2.0; float w = mix(0.6, 0.02, $sharp);
      return smoothstep(t, t + w, v);` },
  { id: 'ground', label: 'From the ground up', icon: 'arrow-up-from-line', hint: 'The lower part of the model, like mud splashed up from the ground.',
    params: [N('height', 'Height', 0.25), N('soft', 'Softness', 0.3), N('breakup', 'Break-up', 0.5), N('scale', 'Break-up size', 1, 0.1, 10, 0.1)],
    glsl: `
      float b = fbm(ms.pos * 5.0 / $scale + 21.0, 5) * 0.5 + 0.5;
      float y = ms.pos01.y + (b - 0.5) * $breakup * 0.4; float s = max($soft * 0.3, 0.005);
      return 1.0 - smoothstep($height - s, $height + s, y);` },
  { id: 'gradient', label: 'Gradient', icon: 'move-vertical', hint: 'A smooth change from one side of the model to the other.',
    params: [S('axis', 'Along', 'y', ['x', 'y', 'z']), N('from', 'From', 0), N('to', 'To', 1)],
    glsl: `float t = $axis < 0.5 ? ms.pos01.x : $axis < 1.5 ? ms.pos01.y : ms.pos01.z; return smoothstep($from, max($to, $from + 0.001), t);` },
  { id: 'noise', label: 'Noise', icon: 'sparkles', hint: 'Random patterns: clouds, cells, spots, scratches, streaks, speckles or cracks.',
    params: [S('type', 'Pattern', 'clouds', NOISE_TYPES), N('scale', 'Size', 1, 0.05, 20, 0.05), N('amount', 'Amount', 0.5), N('sharp', 'Sharpness', 0.5), N('seed', 'Seed', 1, 0, 100, 1)],
    glsl: `
      vec3 q = ms.pos * 4.0 / $scale + vec3($seed * 13.7, $seed * 7.1, $seed * 3.3); float v;
      if ($type < 0.5) v = fbm(q, 6) * 0.5 + 0.5;
      else if ($type < 1.5) v = 1.0 - cellsF1(q * 2.0);
      else if ($type < 2.5) v = 1.0 - smoothstep(0.0, 0.35, cellsF1(q * 3.0)) * step(0.5, hash13(floor(q * 3.0)));
      else if ($type < 3.5) v = scratchField(q * 0.5, 4.0, 0.45);
      else if ($type < 4.5) v = streaks(q, 1.0);
      else if ($type < 5.5) v = step(0.9, hash13(floor(q * 60.0)));
      else v = 1.0 - smoothstep(0.0, 0.05, cellEdge(q * 1.5));
      float t = 1.0 - $amount; float w = mix(0.5, 0.01, $sharp);
      return smoothstep(t - w * 0.5, t + w * 0.5, v);` },
  { id: 'thin', label: 'Thin parts', icon: 'scan-line', hint: 'Thin parts of the model (from the baked thickness), where light would shine through.',
    params: [N('amount', 'Amount', 0.5), N('sharp', 'Sharpness', 0.4)],
    glsl: `float t = 1.0 - $amount; float w = mix(0.5, 0.02, $sharp); return smoothstep(t, t + w, 1.0 - ms.thick);` },
  { id: 'light', label: 'Light from a side', icon: 'sun-dim', hint: 'Bright where a light from one side would hit, for a painted, hand-made look.',
    params: [N('turn', 'Direction (°)', 45, 0, 360, 1), N('rise', 'Height (°)', 45, -90, 90, 1), N('sharp', 'Sharpness', 0.3)],
    glsl: `
      float a = $turn * PI / 180.0, e = $rise * PI / 180.0; vec3 L = vec3(cos(e) * sin(a), sin(e), cos(e) * cos(a));
      float w = mix(1.0, 0.05, $sharp); return smoothstep(-w, w, dot(normalize(ms.nrm), L));` },
  { id: 'parts', label: 'Parts', icon: 'shapes', hint: 'Whole parts of the model or pieces of its texture layout, picked by clicking.',
    params: [S('by', 'Pick by', 'part', ['part', 'piece']), { id: 'ids', label: 'Picked', type: 'ids', def: [] }],
    glsl: `
      float id = $by < 0.5 ? ms.part : ms.island; float hit = 0.0;
      for (int i = 0; i < 32; i++) { if (i >= int($idsN)) break; if (abs($ids[i] - id) < 0.5) hit = 1.0; }
      return hit;` },
];
export const generatorById = (id) => GENERATORS.find((g) => g.id === id) || null;

/* ============================== adjustments ============================== */
export const FILTERS = [
  { id: 'hsl', label: 'Hue and saturation', icon: 'palette', params: [N('hue', 'Hue (°)', 0, -180, 180, 1), N('sat', 'Saturation', 0, -1, 1), N('light', 'Lightness', 0, -1, 1)],
    glsl: `vec3 h = rgb2hsv(s.color); h.x = fract(h.x + $hue / 360.0); h.y = clamp(h.y * (1.0 + $sat), 0.0, 1.0); h.z = clamp(h.z + $light * (($light > 0.0) ? (1.0 - h.z) : h.z), 0.0, 1.0); s.color = hsv2rgb(h); return s;` },
  { id: 'levels', label: 'Levels', icon: 'sliders-horizontal', params: [S('target', 'Channel', 'color', ['color', 'rough', 'metal', 'height']), N('inLo', 'Input black', 0), N('inHi', 'Input white', 1), N('gamma', 'Midtones', 1, 0.1, 5), N('outLo', 'Output black', 0), N('outHi', 'Output white', 1)],
    glsl: `
      #define LV(x) (mix($outLo, $outHi, pow(clamp((x - $inLo) / max($inHi - $inLo, 1e-4), 0.0, 1.0), 1.0 / $gamma)))
      if ($target < 0.5) s.color = vec3(LV(s.color.r), LV(s.color.g), LV(s.color.b));
      else if ($target < 1.5) s.rough = LV(s.rough);
      else if ($target < 2.5) s.metal = LV(s.metal);
      else s.height = LV(s.height * 0.5 + 0.5) * 2.0 - 1.0;
      #undef LV
      return s;` },
  { id: 'tint', label: 'Tint', icon: 'paint-bucket', params: [C('color', 'Color', '#d9a066'), N('amount', 'Amount', 0.5), S('mode', 'Mode', 'color', ['color', 'multiply', 'overlay'])],
    glsl: `
      vec3 t = $color; vec3 c = s.color;
      if ($mode < 0.5) { vec3 h = rgb2hsv(c); vec3 th = rgb2hsv(t); c = hsv2rgb(vec3(th.x, th.y, h.z)); }
      else if ($mode < 1.5) c = c * t;
      else c = mix(2.0 * c * t, 1.0 - 2.0 * (1.0 - c) * (1.0 - t), step(0.5, c));
      s.color = mix(s.color, c, $amount); return s;` },
  { id: 'contrast', label: 'Brightness and contrast', icon: 'contrast', params: [N('bright', 'Brightness', 0, -1, 1), N('contrast', 'Contrast', 0, -1, 1)],
    glsl: `s.color = clamp((s.color - 0.5) * (1.0 + $contrast) + 0.5 + $bright * 0.5, 0.0, 1.0); return s;` },
  { id: 'invert', label: 'Invert', icon: 'flip-vertical', params: [S('target', 'Channel', 'color', ['color', 'rough', 'metal', 'height'])],
    glsl: `if ($target < 0.5) s.color = 1.0 - s.color; else if ($target < 1.5) s.rough = 1.0 - s.rough; else if ($target < 2.5) s.metal = 1.0 - s.metal; else s.height = -s.height; return s;` },
  { id: 'heightscale', label: 'Height strength', icon: 'mountain', params: [N('amount', 'Strength', 1, 0, 4), N('offset', 'Raise or lower', 0, -1, 1)],
    glsl: `s.height = clamp(s.height * $amount + $offset, -1.0, 1.0); return s;` },
  { id: 'blur', label: 'Blur', icon: 'droplets', params: [N('radius', 'Radius (pixels)', 3, 0, 32, 0.5)], neighbors: true,
    glsl: `
      Surf acc = surfOf(vec3(0.0), 0.0, 0.0, 0.0); acc.emit = vec3(0.0); acc.alpha = 0.0; float wsum = 0.0;
      for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
        vec2 o = vec2(float(x), float(y)) * $radius / 3.0 * uTexel; float w = exp(-float(x * x + y * y) / 6.0);
        Surf t = readBelow(vUv + o); acc.color += t.color * w; acc.rough += t.rough * w; acc.metal += t.metal * w; acc.height += t.height * w; acc.emit += t.emit * w; acc.alpha += t.alpha * w; wsum += w;
      }
      acc.color /= wsum; acc.rough /= wsum; acc.metal /= wsum; acc.height /= wsum; acc.emit /= wsum; acc.alpha /= wsum; return acc;` },
  { id: 'sharpen', label: 'Sharpen', icon: 'focus', params: [N('amount', 'Amount', 0.5, 0, 3), N('radius', 'Radius (pixels)', 1.5, 0.5, 8, 0.5)], neighbors: true,
    glsl: `
      Surf a = readBelow(vUv + vec2($radius, 0.0) * uTexel), b = readBelow(vUv - vec2($radius, 0.0) * uTexel), c = readBelow(vUv + vec2(0.0, $radius) * uTexel), d = readBelow(vUv - vec2(0.0, $radius) * uTexel);
      s.color = clamp(s.color + (s.color * 4.0 - a.color - b.color - c.color - d.color) * $amount * 0.25, 0.0, 1.0);
      s.height = clamp(s.height + (s.height * 4.0 - a.height - b.height - c.height - d.height) * $amount * 0.25, -1.0, 1.0); return s;` },
];
export const filterById = (id) => FILTERS.find((f) => f.id === id) || null;

/** Default settings for a material, generator or adjustment. */
export function defaultsOf(def) { const o = {}; for (const p of def?.params || []) o[p.id] = Array.isArray(p.def) ? p.def.slice() : p.def; return o; }

/* ============================== smart materials ============================== */
// Layers inside a smart material, bottom first. m(): a fill with a material; g(): a mask generator.
const m = (name, mat, params = {}, o = {}) => ({ kind: 'fill', name, fill: { mat, params, ...(o.fill || {}) }, ...o });
const g = (kind, params = {}, mode = 'multiply', opacity = 1) => ({ kind, params, mode, opacity });
const mask = (gens, o = {}) => ({ base: 1, gens, ...o });

export const SMART_MATERIALS = [
  { id: 'worn-paint', label: 'Worn painted metal', swatch: ['#2f6db5', '#c2c5c9'], hint: 'Paint over steel, rubbed off at the edges, with dirt in the creases and dust on top.',
    layers: [
      m('Steel', 'steel', { brushed: 0.2 }),
      m('Paint', 'painted', { color: '#2f6db5' }, { mask: mask([g('edges', { amount: 0.42, breakup: 0.7 }, 'replace'), g('noise', { type: 'spots', amount: 0.2, scale: 0.6 }, 'max')], { invert: true }) }),
      m('Dirt', 'ground', { rough: 0.95 }, { chans: { color: true, rough: true, metal: true, height: false }, opacity: 0.85, mask: mask([g('dirt', { amount: 0.45 }, 'replace')]) }),
      m('Dust', 'dust', {}, { chans: { color: true, rough: true, metal: true, height: false }, opacity: 0.6, mask: mask([g('up', { amount: 0.3, breakup: 0.5 }, 'replace'), g('noise', { type: 'clouds', amount: 0.6, sharp: 0.2 })]) }),
    ] },
  { id: 'rusty-iron', label: 'Rusty iron', swatch: ['#9b4a1e', '#8c8f93'], hint: 'Cast iron rusting from the creases out, with bare metal on the edges.',
    layers: [
      m('Iron', 'iron'),
      m('Rust', 'rust', {}, { mask: mask([g('dirt', { amount: 0.55, breakup: 0.7 }, 'replace'), g('noise', { type: 'clouds', amount: 0.45, sharp: 0.4 }, 'max')]) }),
      m('Bare edges', 'steel', { rough: 0.25 }, { opacity: 0.9, mask: mask([g('edges', { amount: 0.3, sharp: 0.8 }, 'replace')]) }),
    ] },
  { id: 'old-wood', label: 'Old painted wood', swatch: ['#d8d3c6', '#6a4021'], hint: 'Wood planks under cracked paint that wore away at the edges.',
    layers: [
      m('Wood', 'planks'),
      m('Paint', 'paint', { color: '#cfd6cf' }, { mask: mask([g('edges', { amount: 0.5, breakup: 0.8 }, 'replace'), g('noise', { type: 'cracks', amount: 0.35, scale: 0.8 }, 'max')], { invert: true }) }),
      m('Grime', 'ground', {}, { chans: { color: true, rough: true, metal: false, height: false }, opacity: 0.7, mask: mask([g('dirt', { amount: 0.5 }, 'replace')]) }),
    ] },
  { id: 'weathered-stone', label: 'Weathered stone', swatch: ['#8b8780', '#5d7a2c'], hint: 'Stone with dirt in the cracks and moss growing on top and in the shade.',
    layers: [
      m('Stone', 'stone'),
      m('Dirt', 'ground', {}, { chans: { color: true, rough: true, metal: false, height: false }, opacity: 0.8, mask: mask([g('dirt', { amount: 0.5 }, 'replace')]) }),
      m('Moss', 'moss', {}, { mask: mask([g('up', { amount: 0.35, breakup: 0.6 }, 'replace'), g('ao', { amount: 0.45 }, 'max'), g('noise', { type: 'clouds', amount: 0.55, sharp: 0.5 })]) }),
    ] },
  { id: 'scratched-plastic', label: 'Scratched plastic', swatch: ['#e3ddd1', '#9e978a'], hint: 'Plastic with light scratches and dirt in the gaps.',
    layers: [
      m('Plastic', 'plastic'),
      m('Scratches', 'plastic', { color: '#f2eee6', rough: 0.7 }, { chans: { color: true, rough: true, metal: false, height: true }, opacity: 0.8, mask: mask([g('noise', { type: 'scratches', amount: 0.6, scale: 0.4 }, 'replace')]) }),
      m('Dirt', 'ground', {}, { chans: { color: true, rough: true, metal: false, height: false }, opacity: 0.6, mask: mask([g('dirt', { amount: 0.4 }, 'replace')]) }),
    ] },
  { id: 'worn-leather', label: 'Worn leather', swatch: ['#6a3e23', '#a7784f'], hint: 'Leather rubbed light and smooth where it sticks out, darker in the folds.',
    layers: [
      m('Leather', 'leather'),
      m('Rubbed', 'leather', { color: '#a7784f', rough: 0.4, grain: 0.2 }, { opacity: 0.9, mask: mask([g('edges', { amount: 0.5, sharp: 0.3, breakup: 0.4 }, 'replace')]) }),
      m('Folds', 'leather', { color: '#3a2112', rough: 0.7 }, { chans: { color: true, rough: true, metal: false, height: false }, opacity: 0.7, mask: mask([g('dirt', { amount: 0.5 }, 'replace')]) }),
    ] },
  { id: 'aged-bronze', label: 'Aged bronze', swatch: ['#d9aa7e', '#5fa58c'], hint: 'Bronze with green patina in the hollows and polished high points, like an old statue.',
    layers: [
      m('Bronze', 'bronze', { rough: 0.4 }),
      m('Patina', 'patina', {}, { mask: mask([g('dirt', { amount: 0.6, breakup: 0.5 }, 'replace'), g('up', { amount: 0.3, breakup: 0.6 }, 'max'), g('noise', { type: 'clouds', amount: 0.6, sharp: 0.3 })]) }),
      m('Polished', 'bronze', { rough: 0.15 }, { opacity: 0.8, mask: mask([g('edges', { amount: 0.35, sharp: 0.7 }, 'replace')]) }),
    ] },
  { id: 'gold-trim', label: 'Gold with grime', swatch: ['#ffe29b', '#6b5138'], hint: 'Gold with a little dirt in the creases.',
    layers: [
      m('Gold', 'gold'),
      m('Grime', 'ground', {}, { chans: { color: true, rough: true, metal: true, height: false }, opacity: 0.55, mask: mask([g('dirt', { amount: 0.4 }, 'replace')]) }),
    ] },
  { id: 'battle-armor', label: 'Battle-worn armor', swatch: ['#c2c5c9', '#5a4636'], hint: 'Steel covered in scratches, polished edges and dirt.',
    layers: [
      m('Steel', 'steel', { rough: 0.38, brushed: 0.15 }),
      m('Scratches', 'steel', { rough: 0.18, color: '#e2e5e8' }, { opacity: 0.9, mask: mask([g('noise', { type: 'scratches', amount: 0.65, scale: 0.35 }, 'replace')]) }),
      m('Polished edges', 'chrome', { rough: 0.12 }, { opacity: 0.8, mask: mask([g('edges', { amount: 0.35, sharp: 0.7 }, 'replace')]) }),
      m('Dirt', 'ground', {}, { chans: { color: true, rough: true, metal: true, height: false }, opacity: 0.8, mask: mask([g('dirt', { amount: 0.5, breakup: 0.6 }, 'replace'), g('ground', { height: 0.2 }, 'max')]) }),
    ] },
  { id: 'dusty-fabric', label: 'Dusty fabric', swatch: ['#3b5a7a', '#b6ad9f'], hint: 'Woven cloth with dust on top and dirt along the bottom.',
    layers: [
      m('Fabric', 'fabric'),
      m('Dust', 'dust', {}, { chans: { color: true, rough: true, metal: false, height: false }, opacity: 0.7, mask: mask([g('up', { amount: 0.35, breakup: 0.5 }, 'replace')]) }),
      m('Dirt', 'ground', {}, { chans: { color: true, rough: true, metal: false, height: false }, opacity: 0.7, mask: mask([g('ground', { height: 0.2, breakup: 0.7 }, 'replace')]) }),
    ] },
  { id: 'muddy', label: 'Muddy from below', swatch: ['#2a2a2c', '#4b3929'], hint: 'Mud splashed up from the ground and caked in the creases.',
    layers: [
      m('Rubber', 'rubber'),
      m('Mud', 'mud', {}, { mask: mask([g('ground', { height: 0.35, breakup: 0.8 }, 'replace'), g('dirt', { amount: 0.4 }, 'max')]) }),
    ] },
  { id: 'snowy-rock', label: 'Snowy rock', swatch: ['#8b8780', '#f4f7fb'], hint: 'Rock with snow settled on every surface that faces up.',
    layers: [
      m('Stone', 'stone'),
      m('Snow', 'snow', {}, { mask: mask([g('up', { amount: 0.4, sharp: 0.7, breakup: 0.4 }, 'replace')]) }),
    ] },
  { id: 'mossy-bricks', label: 'Mossy bricks', swatch: ['#9a4a34', '#5d7a2c'], hint: 'A brick wall with moss low down and in the mortar.',
    layers: [
      m('Bricks', 'bricks'),
      m('Moss', 'moss', {}, { mask: mask([g('ground', { height: 0.3, breakup: 0.8 }, 'replace'), g('ao', { amount: 0.4 }, 'max'), g('noise', { type: 'clouds', amount: 0.55 })]) }),
    ] },
  { id: 'clean-car', label: 'Car paint with dust', swatch: ['#a3141c', '#b6ad9f'], hint: 'Glossy car paint with a little dust on top.',
    layers: [
      m('Paint', 'carpaint'),
      m('Dust', 'dust', {}, { chans: { color: true, rough: true, metal: true, height: false }, opacity: 0.4, mask: mask([g('up', { amount: 0.25, breakup: 0.6 }, 'replace')]) }),
    ] },
];
export const smartById = (id) => SMART_MATERIALS.find((s) => s.id === id) || null;
