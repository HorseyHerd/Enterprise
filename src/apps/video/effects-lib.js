// GPU effects for Enterprise Video and Effects. Each effect is a fragment shader body operating on
// the layer texture `u_tex` (frame space). Helpers available: uv (vec2), res (vec2), time (float), rand(vec2).
// Params become uniforms named p_<id>. Colors are vec3 uniforms.

export const EFFECT_CATEGORIES = ['Keying', 'Blur & Sharpen', 'Color', 'Stylize', 'Distort', 'Retro', 'Light', 'AI'];

const P = (id, label, min, max, value, step) => ({ id, label, min, max, value, step, type: 'number' });
const C = (id, label, value) => ({ id, label, value, type: 'color' });

export const EFFECTS = [
  // Green (or blue) screen. Three passes on the GPU, after a "clean plate" (the screen's own color at every pixel,
  // filled in behind the subject from the screen around it; see Compositor.buildPlate):
  //   0: the matte from how much greener (bluer) than the rest each pixel is, measured against the plate, so dark
  //      corners, bright patches, wrinkles and shadows on the screen all key the same; then clean-up levels and gamma;
  //      see-through pixels get the screen's light taken out (what is left is the subject's own color); spill removal.
  //   1: lone specks and pinholes, shrinking or growing the edge.   2: edge softness, light wrap, and the preview views.
  { id: 'chromakey', name: 'Chroma key (green screen)', cat: 'Keying', icon: 'droplet', passes: 4, plate: true, under: true,
    params: [C('key', 'Screen color', '#22c34a'),
      { ...P('gamma', 'Gamma', 0, 100, 50), tip: 'How much of the see-through haze the screen leaves is removed. Higher removes more; lower keeps soft edges such as hair, motion blur and glass more solid. 50 leaves it as it is.' },
      { ...P('clean', 'Clean up the background', 0, 100, 10), tip: 'Clears faint leftovers of the screen: specks, wrinkles and light patches' },
      { ...P('solid', 'Solid subject', 0, 100, 10), tip: 'Fills see-through spots in the subject, such as green-tinted clothes or reflections' },
      { ...P('spill', 'Spill removal', 0, 100, 70), tip: 'Takes away the green (or blue) light that bounced onto the subject' },
      { ...P('feather', 'Edge softness', 0, 10, 0.5, 0.5), tip: 'Softens the cut-out edge (pixels)' },
      { ...P('shrink', 'Shrink edges', -10, 10, 0, 0.5), tip: 'Pulls the edge in to drop a green outline. Below zero it grows the edge instead (pixels)' },
      { id: 'plate', label: 'Even out the screen’s light', type: 'bool', value: true, more: true, tip: 'Finds the screen’s color everywhere, so dark corners, bright patches, wrinkles and shadows on the screen come out clean' },
      { ...P('strength', 'Strength', 0, 100, 50), more: true, tip: 'How strongly colors close to the screen color count as screen' },
      { ...P('balance', 'Screen balance', 0, 100, 50), more: true, tip: 'Which of the other two colors decides what is screen. Try it when skin or clothes go see-through' },
      { ...P('denoise', 'Noise reduction', 0, 100, 30), more: true, tip: 'Smooths camera noise before the screen is measured, for steadier edges' },
      { ...P('despot', 'Remove specks', 0, 10, 2, 0.5), more: true, tip: 'Removes lone specks and fills pinholes up to this size (pixels). Hair is kept' },
      { id: 'keepLight', label: 'Keep brightness when removing spill', type: 'bool', value: true, more: true },
      { ...P('wrap', 'Light wrap', 0, 100, 0), more: true, tip: 'Lets the light of what is behind spill over the subject’s edge, so it sits in the new scene' },
      // Exclude the subject picked with AI Select: green light reflected on a person is not keyed out (or tinted)
      { id: 'protect', label: 'Keep the AI-selected subject whole', type: 'bool', value: false, tip: 'Nothing inside the person, animal or object you picked with AI Select is removed, even green light reflected on them' },
      { ...P('protectEdge', 'Keyed edge on the subject', 0, 30, 4), showIf: (q) => !!q.protect, tip: 'How far in from the subject\'s outline the green screen still works, for clean edges (pixels)' },
      { id: 'protectSpill', label: 'Still remove the green tint on the subject', type: 'bool', value: false, showIf: (q) => !!q.protect },
      // what the preview shows (set from the panel, never saved into exports)
      { id: 'view', label: 'Show', type: 'select', value: 0, hidden: true, options: [['0', 'Result'], ['1', 'Matte'], ['2', 'Status'], ['3', 'Screen']] }],
    skipPass: (i, q) => (i === 2 ? !(+q.despot > 0) && !+q.shrink : i === 3 ? !(+q.feather > 0) && !(+q.wrap > 0) && !(+q.view > 0) : false),
    head: `
      int kDom() { return (p_key.g >= p_key.r && p_key.g >= p_key.b) ? 1 : (p_key.b >= p_key.r ? 2 : 0); }
      vec3 kPerm(vec3 c, int d) { return d == 1 ? c.grb : (d == 2 ? c.brg : c); }
      vec3 kUnperm(vec3 q, int d) { return d == 1 ? q.yxz : (d == 2 ? q.yzx : q); }
      float kAvg(vec3 q) { float b = p_balance / 100.0; return q.y * b + q.z * (1.0 - b); }
      float kMax(vec3 q) { float b = p_balance / 100.0; return max(q.y * min(1.0, 2.0 * b), q.z * min(1.0, 2.0 - 2.0 * b)); }
      float kDiff(vec3 c, int d) { vec3 q = kPerm(c, d); return q.x - kMax(q); }
      vec3 kPlate(vec2 uv) { return u_hasPlate > 0.5 ? texture(u_plate, uv * u_plateScale).rgb : p_key; }
      // How clearly a pixel is not the screen: its hue (color without brightness) far from the screen's there.
      float kCore(vec2 uv) { vec3 c = texture(u_tex, uv + 0.5 / res).rgb, s = kPlate(uv); float cs = c.r + c.g + c.b; if (cs < 0.03) return 1.0; // (2x2 average: less noise)
        float lo = 0.12 - p_solid * 0.0006; return smoothstep(lo, lo + 0.08, distance(c / cs, s / max(s.r + s.g + s.b, 0.001))); }
    `,
    glsl: `
      int d = kDom(); vec2 px = 1.0 / res;
      if (u_pass == 0) { // the matte: how much greener (bluer) than the rest each pixel is, against the screen's own color there
        vec4 c = texture(u_tex, uv); vec3 s = kPlate(uv);
        vec3 m = c.rgb; // measured on a smoothed picture (less camera noise); the colors come from the sharp one later
        if (p_denoise > 0.0) { // edge-safe: only neighbors of nearly the same color are averaged, so hair strands stay sharp
          vec3 acc = c.rgb; float ws = 1.0, h = 0.0015 + p_denoise * 0.00008;
          for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
            if (i == 0 && j == 0) continue;
            vec3 t = texture(u_tex, uv + vec2(float(i), float(j)) * px).rgb, dd = t - c.rgb;
            float w = exp(-dot(dd, dd) / h - float(i * i + j * j) * 0.22); acc += t * w; ws += w;
          }
          m = acc / ws;
        }
        float raw = 1.0 - clamp(kDiff(m, d) * (0.5 + p_strength / 100.0) / max(kDiff(s, d), 0.03), 0.0, 1.0);
        out_c = vec4(c.rgb, raw * c.a);
      } else if (u_pass == 1) { // clean-up levels, solid insides, gamma; see-through pixels get the screen's light taken out; spill
        vec4 c = texture(u_tex, uv); vec3 s = kPlate(uv); float raw = c.a;
        float lo = p_clean / 100.0 * 0.6, hi = 1.0 - p_solid / 100.0 * 0.6;
        float a = clamp((raw - lo) / max(hi - lo, 0.02), 0.0, 1.0);
        // Inside the subject a flat, even area whose color is clearly not the screen's (bluish clothes on blue, teal on green)
        // is solid, even if it looks partly like the screen. Gradients (motion blur, soft focus) and thin hair are left as measured.
        float gate = smoothstep(0.4 - p_solid * 0.002, 0.55 - p_solid * 0.002, raw);
        if (gate > 0.0) {
          float n = 1.0, sum = raw, sq = raw * raw, hue = kCore(uv);
          for (int i = 0; i < 8; i++) {
            float an = float(i) * 0.7853982; vec2 dir = vec2(cos(an), sin(an));
            hue += kCore(uv + dir * 3.0 * px) + kCore(uv + dir * 1.5 * px); // the color: away from the screen's all around
            float r1 = texture(u_tex, uv + dir * 3.0 * px).a, r2 = texture(u_tex, uv + dir * 6.0 * px).a; // the matte: even, not a gradient
            if (r1 < 0.92 && r1 > 0.15) { n += 1.0; sum += r1; sq += r1 * r1; } // clearly screen or clearly solid: not part of the area
            if (r2 < 0.92 && r2 > 0.15) { n += 1.0; sum += r2; sq += r2 * r2; }
          }
          float mean = sum / n, sd = sqrt(max(sq / n - mean * mean, 0.0));
          a = max(a, smoothstep(0.75, 0.95, hue / 17.0) * gate * (1.0 - smoothstep(0.06, 0.11, sd)));
        }
        a = pow(a, exp2((p_gamma - 50.0) / 25.0)); // gamma 0..100: x4 more solid .. x4 more removed, 50 = as is
        float keep = 0.0;
        if (p_protect > 0.5 && u_hasMask > 0.5) { // the excluded subject: fully kept, shrunk a little so its outline is still keyed cleanly
          float mm = maskAt(uv);
          if (p_protectEdge > 0.0 && mm > 0.0) for (int i = 0; i < 8; i++) { float an = float(i) * 0.7853982; mm = min(mm, maskAt(uv + vec2(cos(an), sin(an)) * p_protectEdge * px)); }
          keep = smoothstep(0.4, 0.9, mm); a = max(a, keep);
        }
        vec3 col = a > 0.02 ? clamp((c.rgb - (1.0 - a) * s) / a, 0.0, 1.0) : c.rgb; // see-through: the screen's light taken out
        vec3 q = kPerm(col, d);
        // screen light that bounced onto the subject: on green down to the average of the other two; on blue, where blue clothes
        // are common and spill is weaker, more gently (down to the larger of the two, and a little less of it)
        float sp = d == 2 ? max(0.0, q.x - kMax(q)) * p_spill / 125.0 : max(0.0, q.x - kAvg(q)) * p_spill / 100.0;
        q.x -= sp; col = kUnperm(q, d);
        if (p_keepLight > 0.5) col += sp * (d == 1 ? 0.587 : (d == 2 ? 0.114 : 0.299));
        col = mix(col, c.rgb, keep * (1.0 - p_protectSpill));
        out_c = vec4(clamp(col, 0.0, 1.0), a);
      } else if (u_pass == 2) { // lone specks and pinholes; shrinking or growing the edge
        vec4 c = texture(u_tex, uv); float a = c.a; vec3 col = c.rgb;
        if (p_despot > 0.0) {
          float mx = 0.0, mn = 1.0;
          for (int i = 0; i < 16; i++) { float an = float(i) * 0.3926991; float sa = texture(u_tex, uv + vec2(cos(an), sin(an)) * p_despot * px).a; mx = max(mx, sa); mn = min(mn, sa); }
          if (mx < 0.04 || (a < 0.4 && mx < 0.12)) a = 0.0; else if (mn > 0.96) a = 1.0; // a lone speck (nothing around it) / a pinhole (solid all around)
        }
        if (p_shrink != 0.0) {
          float r = abs(p_shrink); float e = a;
          for (int i = 0; i < 12; i++) {
            float an = float(i) * 0.5235988; vec2 o = vec2(cos(an), sin(an)) * r * px;
            vec4 s1 = texture(u_tex, uv + o), s2 = texture(u_tex, uv + o * 0.5);
            if (p_shrink > 0.0) e = min(e, min(s1.a, s2.a));
            else { if (s1.a > e) { e = s1.a; col = s1.rgb; } if (s2.a > e) { e = s2.a; col = s2.rgb; } } // grown: the color it grew from
          }
          a = e;
        }
        out_c = vec4(col, a);
      } else { // edge softness, light wrap, and what the preview shows
        vec4 c = texture(u_tex, uv); float a = c.a; vec3 col = c.rgb;
        if (p_feather > 0.0) {
          float sa = a, ws = 1.0; vec3 sc = c.rgb * a;
          for (int i = 0; i < 16; i++) {
            float t = (float(i) + 0.5) / 16.0, an = float(i) * 2.3999632, w = 1.0 - t * 0.8;
            vec4 s1 = texture(u_tex, uv + vec2(cos(an), sin(an)) * p_feather * sqrt(t) * px);
            sa += s1.a * w; sc += s1.rgb * s1.a * w; ws += w;
          }
          if (sa > 0.0) col = mix(sc / sa, c.rgb, smoothstep(0.0, 0.6, c.a)); // the edge takes its color from the subject next to it
          a = sa / ws;
        }
        if (p_wrap > 0.0 && u_hasUnder > 0.5) { // the light of what is behind, over the subject's edge
          float outside = 0.0; vec3 bg = vec3(0.0);
          for (int i = 0; i < 12; i++) { float an = float(i) * 0.5235988 + 0.26; vec2 o = vec2(cos(an), sin(an)) * 9.0 * px; outside += 1.0 - texture(u_tex, uv + o).a; bg += texture(u_under, uv + o).rgb; }
          float w = clamp(outside / 12.0 * 1.6, 0.0, 1.0) * p_wrap / 100.0; bg /= 12.0;
          col = mix(col, 1.0 - (1.0 - col) * (1.0 - bg), w);
        }
        if (p_view > 0.5) {
          if (p_view < 1.5) out_c = vec4(vec3(a), 1.0);
          else if (p_view < 2.5) out_c = vec4(vec3(a >= 0.98 ? 1.0 : (a <= 0.02 ? 0.0 : 0.5)), 1.0);
          else out_c = vec4(kPlate(uv), 1.0);
        } else out_c = vec4(col, a);
      }` },
  { id: 'lumakey', name: 'Luma key', cat: 'Keying', icon: 'contrast', params: [P('threshold', 'Threshold', 0, 100, 20), P('softness', 'Softness', 0, 100, 10), { id: 'invert', label: 'Key out bright areas', type: 'bool', value: false }],
    glsl: `vec4 c = texture(u_tex, uv); float L = dot(c.rgb, vec3(0.299,0.587,0.114)); float t = p_threshold/100.0; float s = p_softness/100.0 + 0.001; float a = smoothstep(t, t + s, L); if (p_invert > 0.5) a = 1.0 - smoothstep(1.0 - t - s, 1.0 - t, L); out_c = vec4(c.rgb, c.a * a);` },
  { id: 'blur', name: 'Gaussian blur', cat: 'Blur & Sharpen', icon: 'droplet', twoPass: true, params: [P('radius', 'Radius', 0, 60, 8)],
    glsl: `
      vec4 acc = vec4(0.0); float wsum = 0.0; float r = max(p_radius, 0.001);
      for (int i = -12; i <= 12; i++) { float f = float(i); float w = exp(-f*f/ (2.0*36.0)); vec2 o = u_dir * f * r / 6.0 / res; acc += texture(u_tex, uv + o) * w; wsum += w; }
      out_c = acc / wsum;` },
  { id: 'dirblur', name: 'Motion blur', cat: 'Blur & Sharpen', icon: 'move-horizontal', params: [P('length', 'Length', 0, 120, 30), P('angle', 'Angle', 0, 360, 0)],
    glsl: `vec2 d = vec2(cos(radians(p_angle)), sin(radians(p_angle))) * p_length / res; vec4 acc = vec4(0.0); for (int i = 0; i < 24; i++) { float t = float(i)/23.0 - 0.5; acc += texture(u_tex, uv + d * t); } out_c = acc / 24.0;` },
  { id: 'zoomblur', name: 'Zoom blur', cat: 'Blur & Sharpen', icon: 'zoom-in', params: [P('amount', 'Amount', 0, 100, 30), P('cx', 'Center X', 0, 100, 50), P('cy', 'Center Y', 0, 100, 50)],
    glsl: `vec2 c = vec2(p_cx, p_cy) / 100.0; vec4 acc = vec4(0.0); for (int i = 0; i < 24; i++) { float s = 1.0 - p_amount / 100.0 * 0.3 * float(i) / 23.0; acc += texture(u_tex, c + (uv - c) * s); } out_c = acc / 24.0;` },
  { id: 'sharpen', name: 'Sharpen', cat: 'Blur & Sharpen', icon: 'focus', params: [P('amount', 'Amount', 0, 200, 60)],
    glsl: `vec2 px = 1.0 / res; vec4 c = texture(u_tex, uv); vec4 b = (texture(u_tex, uv + vec2(px.x,0.0)) + texture(u_tex, uv - vec2(px.x,0.0)) + texture(u_tex, uv + vec2(0.0,px.y)) + texture(u_tex, uv - vec2(0.0,px.y))) * 0.25; out_c = vec4(c.rgb + (c.rgb - b.rgb) * p_amount / 50.0, c.a);` },
  { id: 'bw', name: 'Black & white', cat: 'Color', icon: 'contrast', params: [P('amount', 'Amount', 0, 100, 100), P('contrast', 'Contrast', -50, 100, 15)],
    glsl: `vec4 c = texture(u_tex, uv); float L = dot(c.rgb, vec3(0.299,0.587,0.114)); L = (L - 0.5) * (1.0 + p_contrast/100.0) + 0.5; out_c = vec4(mix(c.rgb, vec3(L), p_amount/100.0), c.a);` },
  { id: 'duotone', name: 'Duotone', cat: 'Color', icon: 'blend', params: [C('dark', 'Shadows', '#1b1464'), C('light', 'Highlights', '#ff7a59'), P('amount', 'Amount', 0, 100, 100)],
    glsl: `vec4 c = texture(u_tex, uv); float L = dot(c.rgb, vec3(0.299,0.587,0.114)); out_c = vec4(mix(c.rgb, mix(p_dark, p_light, L), p_amount/100.0), c.a);` },
  { id: 'tint', name: 'Color tint', cat: 'Color', icon: 'palette', params: [C('color', 'Color', '#ff9a3d'), P('amount', 'Amount', 0, 100, 35)],
    glsl: `vec4 c = texture(u_tex, uv); float L = dot(c.rgb, vec3(0.299,0.587,0.114)); out_c = vec4(mix(c.rgb, p_color * L * 1.6, p_amount/100.0), c.a);` },
  { id: 'huecycle', name: 'Hue cycle', cat: 'Color', icon: 'rainbow', params: [P('speed', 'Speed', 0, 360, 60), P('shift', 'Shift', 0, 360, 0)],
    glsl: `vec4 c = texture(u_tex, uv); float a = radians(p_shift + time * p_speed); float Y = dot(c.rgb, vec3(0.299,0.587,0.114)); float I = dot(c.rgb, vec3(0.596,-0.274,-0.322)); float Q = dot(c.rgb, vec3(0.211,-0.523,0.312)); float I2 = I*cos(a) - Q*sin(a); float Q2 = I*sin(a) + Q*cos(a); out_c = vec4(Y + 0.956*I2 + 0.621*Q2, Y - 0.272*I2 - 0.647*Q2, Y - 1.106*I2 + 1.703*Q2, c.a);` },
  { id: 'invert', name: 'Invert', cat: 'Color', icon: 'contrast', params: [P('amount', 'Amount', 0, 100, 100)],
    glsl: `vec4 c = texture(u_tex, uv); out_c = vec4(mix(c.rgb, 1.0 - c.rgb, p_amount/100.0), c.a);` },
  { id: 'glow', name: 'Glow / bloom', cat: 'Light', icon: 'sun', params: [P('threshold', 'Threshold', 0, 100, 60), P('intensity', 'Intensity', 0, 300, 120), P('radius', 'Radius', 1, 40, 12), C('color', 'Tint', '#ffffff')],
    glsl: `
      vec4 c = texture(u_tex, uv); vec3 acc = vec3(0.0); float ws = 0.0; float t = p_threshold / 100.0;
      for (int y = -4; y <= 4; y++) for (int x = -4; x <= 4; x++) { vec2 o = vec2(float(x), float(y)) * p_radius / 4.0 / res; vec4 s = texture(u_tex, uv + o); float w = exp(-float(x*x+y*y)/8.0); vec3 b = max(s.rgb - t, 0.0) / max(1.0 - t, 0.01); acc += b * w * s.a; ws += w; }
      out_c = vec4(c.rgb + acc / ws * p_intensity / 100.0 * p_color, max(c.a, clamp(length(acc/ws),0.0,1.0)));` },
  { id: 'vignette', name: 'Vignette', cat: 'Light', icon: 'aperture', params: [P('amount', 'Amount', 0, 100, 45), P('size', 'Size', 10, 100, 60), P('softness', 'Softness', 1, 100, 50)],
    glsl: `vec4 c = texture(u_tex, uv); vec2 d = (uv - 0.5) * vec2(res.x/res.y, 1.0); float r = length(d); float s = p_size/100.0*0.8; float v = smoothstep(s, s + p_softness/100.0*0.6, r); out_c = vec4(c.rgb * (1.0 - v * p_amount/100.0), c.a);` },
  { id: 'lightleak', name: 'Light leak', cat: 'Light', icon: 'sunrise', params: [C('color', 'Color', '#ff8a3d'), P('intensity', 'Intensity', 0, 100, 55), P('speed', 'Drift speed', 0, 100, 25), P('position', 'Position', 0, 100, 20)],
    glsl: `vec4 c = texture(u_tex, uv); float t = time * p_speed / 100.0; vec2 p = vec2(p_position/100.0 + 0.25*sin(t), 0.2 + 0.15*cos(t*0.7)); float d = length((uv - p) * vec2(1.0, 1.6)); float l = exp(-d*d*3.0) * p_intensity/100.0; out_c = vec4(c.rgb + p_color * l * 1.2 + vec3(l*0.15), c.a);` },
  { id: 'pixelate', name: 'Pixelate', cat: 'Stylize', icon: 'grid-3x3', params: [P('size', 'Block size', 1, 100, 18)],
    glsl: `vec2 b = max(p_size, 1.0) / res; vec2 q = (floor(uv / b) + 0.5) * b; out_c = texture(u_tex, q);` },
  { id: 'posterize', name: 'Posterize', cat: 'Stylize', icon: 'layers', params: [P('levels', 'Levels', 2, 16, 5)],
    glsl: `vec4 c = texture(u_tex, uv); float n = max(p_levels - 1.0, 1.0); out_c = vec4(floor(c.rgb * n + 0.5) / n, c.a);` },
  { id: 'comic', name: 'Comic / cartoon', cat: 'Stylize', icon: 'pen-tool', params: [P('levels', 'Color levels', 2, 10, 5), P('edges', 'Edge strength', 0, 100, 70)],
    glsl: `
      vec2 px = 1.0/res; vec4 c = texture(u_tex, uv); float n = p_levels - 1.0;
      float l00 = dot(texture(u_tex, uv + vec2(-px.x,-px.y)).rgb, vec3(0.333)); float l10 = dot(texture(u_tex, uv + vec2(px.x,-px.y)).rgb, vec3(0.333));
      float l01 = dot(texture(u_tex, uv + vec2(-px.x,px.y)).rgb, vec3(0.333)); float l11 = dot(texture(u_tex, uv + vec2(px.x,px.y)).rgb, vec3(0.333));
      float e = length(vec2(l00 + l01 - l10 - l11, l00 + l10 - l01 - l11)) * 4.0;
      vec3 q = floor(c.rgb * n + 0.5) / n; out_c = vec4(q * (1.0 - smoothstep(0.2, 0.6, e) * p_edges/100.0), c.a);` },
  { id: 'halftone', name: 'Halftone', cat: 'Stylize', icon: 'circle-dot', params: [P('size', 'Dot size', 3, 40, 10)],
    glsl: `vec2 cell = vec2(p_size) / res; vec2 g = (floor(uv / cell) + 0.5) * cell; vec4 c = texture(u_tex, g); float L = dot(c.rgb, vec3(0.299,0.587,0.114)); float d = length((uv - g) / cell); out_c = vec4(vec3(step(sqrt(1.0 - L) * 0.6, d)), c.a);` },
  { id: 'mirror', name: 'Mirror', cat: 'Distort', icon: 'flip-horizontal-2', params: [{ id: 'mode', label: 'Mode', type: 'select', value: 0, options: [['0', 'Left to right'], ['1', 'Right to left'], ['2', 'Top to bottom'], ['3', 'Quad']] }],
    glsl: `vec2 q = uv; if (p_mode < 0.5) q.x = q.x > 0.5 ? 1.0 - q.x : q.x; else if (p_mode < 1.5) q.x = q.x < 0.5 ? 1.0 - q.x : q.x; else if (p_mode < 2.5) q.y = q.y > 0.5 ? 1.0 - q.y : q.y; else q = abs(q - 0.5) * -1.0 + 0.5; out_c = texture(u_tex, q);` },
  { id: 'kaleido', name: 'Kaleidoscope', cat: 'Distort', icon: 'hexagon', params: [P('segments', 'Segments', 2, 16, 6), P('spin', 'Spin speed', 0, 100, 10)],
    glsl: `vec2 p = uv - 0.5; float r = length(p); float a = atan(p.y, p.x) + time * p_spin / 50.0; float s = 6.2831853 / p_segments; a = mod(a, s); a = abs(a - s / 2.0); out_c = texture(u_tex, 0.5 + r * vec2(cos(a), sin(a)));` },
  { id: 'wave', name: 'Wave', cat: 'Distort', icon: 'waves', params: [P('amplitude', 'Amplitude', 0, 100, 20), P('frequency', 'Frequency', 1, 50, 10), P('speed', 'Speed', 0, 100, 30)],
    glsl: `vec2 q = uv; q.x += sin(uv.y * p_frequency + time * p_speed / 10.0) * p_amplitude / 1000.0; q.y += cos(uv.x * p_frequency * 0.7 + time * p_speed / 12.0) * p_amplitude / 1500.0; out_c = texture(u_tex, q);` },
  { id: 'bulge', name: 'Bulge / pinch', cat: 'Distort', icon: 'circle', params: [P('amount', 'Amount', -100, 100, 45), P('radius', 'Radius', 5, 100, 40), P('cx', 'Center X', 0, 100, 50), P('cy', 'Center Y', 0, 100, 50)],
    glsl: `vec2 c = vec2(p_cx, p_cy) / 100.0; vec2 d = (uv - c) * vec2(res.x/res.y, 1.0); float r = length(d); float R = p_radius / 100.0; vec2 q = uv; if (r < R) { float f = pow(r / R, 1.0 + p_amount / 100.0) * R / max(r, 1e-4); q = c + (uv - c) * f; } out_c = texture(u_tex, q);` },
  { id: 'swirl', name: 'Swirl', cat: 'Distort', icon: 'refresh-cw', params: [P('angle', 'Angle', -720, 720, 180), P('radius', 'Radius', 5, 100, 45)],
    glsl: `vec2 d = (uv - 0.5) * vec2(res.x/res.y, 1.0); float r = length(d); float R = p_radius / 100.0; float a = r < R ? radians(p_angle) * pow(1.0 - r / R, 2.0) : 0.0; vec2 rd = vec2(d.x*cos(a) - d.y*sin(a), d.x*sin(a) + d.y*cos(a)); out_c = texture(u_tex, 0.5 + rd / vec2(res.x/res.y, 1.0));` },
  { id: 'shake', name: 'Camera shake', cat: 'Distort', icon: 'move', params: [P('intensity', 'Intensity', 0, 100, 25), P('speed', 'Speed', 1, 100, 40)],
    glsl: `float t = floor(time * p_speed / 4.0); vec2 o = (vec2(rand(vec2(t, 1.3)), rand(vec2(t, 7.1))) - 0.5) * p_intensity / 600.0; float z = 1.0 + p_intensity / 1500.0; out_c = texture(u_tex, (uv - 0.5) / z + 0.5 + o);` },
  { id: 'rgbsplit', name: 'Chromatic aberration', cat: 'Retro', icon: 'aperture', params: [P('amount', 'Amount', 0, 100, 20), P('angle', 'Angle', 0, 360, 0)],
    glsl: `vec2 d = vec2(cos(radians(p_angle)), sin(radians(p_angle))) * p_amount / res * 0.6; vec4 c = texture(u_tex, uv); out_c = vec4(texture(u_tex, uv + d).r, c.g, texture(u_tex, uv - d).b, c.a);` },
  { id: 'glitch', name: 'Glitch', cat: 'Retro', icon: 'zap', params: [P('amount', 'Amount', 0, 100, 40), P('speed', 'Speed', 1, 100, 30)],
    glsl: `
      float t = floor(time * p_speed / 5.0); float amt = p_amount / 100.0; vec2 q = uv;
      float band = floor(uv.y * 24.0); float r = rand(vec2(band, t));
      if (r < amt * 0.5) q.x += (rand(vec2(t, band)) - 0.5) * 0.12 * amt;
      vec2 d = vec2(0.012 * amt * sin(t * 13.7), 0.0);
      vec4 c = texture(u_tex, q); out_c = vec4(texture(u_tex, q + d).r, c.g, texture(u_tex, q - d).b, c.a);
      if (rand(vec2(t * 3.1, floor(uv.y * 90.0))) < amt * 0.04) out_c.rgb = vec3(1.0) - out_c.rgb;` },
  { id: 'vhs', name: 'VHS tape', cat: 'Retro', icon: 'film', params: [P('amount', 'Amount', 0, 100, 55)],
    glsl: `
      float a = p_amount / 100.0; vec2 q = uv; q.x += sin(uv.y * 300.0 + time * 4.0) * 0.0015 * a + (rand(vec2(floor(time * 20.0), floor(uv.y * 60.0))) - 0.5) * 0.004 * a;
      vec4 c = texture(u_tex, q); float r = texture(u_tex, q + vec2(0.004 * a, 0.0)).r; float b = texture(u_tex, q - vec2(0.004 * a, 0.0)).b;
      vec3 col = vec3(r, c.g, b); col *= 0.92 + 0.08 * sin(uv.y * res.y * 1.5); col += (rand(uv + fract(time)) - 0.5) * 0.12 * a;
      col = mix(col, col * vec3(1.05, 0.98, 1.1), a); out_c = vec4(col, c.a);` },
  { id: 'grain', name: 'Film grain', cat: 'Retro', icon: 'sparkle', params: [P('amount', 'Amount', 0, 100, 25), P('size', 'Grain size', 1, 4, 1.5, 0.5)],
    glsl: `vec4 c = texture(u_tex, uv); vec2 g = floor(uv * res / p_size); float n = rand(g + fract(time * 7.13)) - 0.5; float L = dot(c.rgb, vec3(0.299,0.587,0.114)); out_c = vec4(c.rgb + n * p_amount / 100.0 * 0.35 * (1.2 - abs(L - 0.5)), c.a);` },
  { id: 'oldfilm', name: 'Old film', cat: 'Retro', icon: 'film', params: [P('amount', 'Amount', 0, 100, 70)],
    glsl: `
      float a = p_amount / 100.0; vec2 q = uv + vec2(0.0, (rand(vec2(floor(time*12.0), 3.0)) - 0.5) * 0.004 * a);
      vec4 c = texture(u_tex, q); float L = dot(c.rgb, vec3(0.299,0.587,0.114)); vec3 sep = vec3(L * 1.07, L * 0.92, L * 0.72);
      vec3 col = mix(c.rgb, sep, a); col *= 1.0 - (rand(vec2(floor(time * 18.0), 1.0)) * 0.12 * a);
      float scratch = step(0.997, rand(vec2(floor(uv.x * 400.0), floor(time * 10.0)))) * a; col -= scratch * 0.4;
      float v = length(uv - 0.5); col *= 1.0 - smoothstep(0.35, 0.8, v) * 0.6 * a; out_c = vec4(col, c.a);` },
  { id: 'scanlines', name: 'Scanlines', cat: 'Retro', icon: 'rows-2', params: [P('amount', 'Amount', 0, 100, 40), P('density', 'Density', 50, 800, 300)],
    glsl: `vec4 c = texture(u_tex, uv); float s = 0.5 + 0.5 * sin(uv.y * p_density * 3.14159); out_c = vec4(c.rgb * (1.0 - s * p_amount / 100.0 * 0.6), c.a);` },
  // AI effects use the clip's tracked subject mask (u_mask). Use AI Select → Track subject first.
  { id: 'ai_bgblur', name: 'AI background blur', cat: 'AI', icon: 'focus', needsMask: true, params: [P('radius', 'Blur', 0, 60, 18)],
    glsl: `
      vec4 c = texture(u_tex, uv); float m = maskAt(uv); vec4 acc = vec4(0.0); float ws = 0.0;
      for (int y = -4; y <= 4; y++) for (int x = -4; x <= 4; x++) { vec2 o = vec2(float(x), float(y)) * p_radius / 4.0 / res; float w = exp(-float(x*x+y*y)/10.0); acc += texture(u_tex, uv + o) * w; ws += w; }
      out_c = mix(acc / ws, c, m);` },
  { id: 'ai_remove', name: 'AI remove background', cat: 'AI', icon: 'eraser', needsMask: true, params: [P('feather', 'Edge', 0, 100, 20)],
    glsl: `vec4 c = texture(u_tex, uv); float m = smoothstep(0.5 - p_feather/250.0, 0.5 + p_feather/250.0, maskAt(uv)); out_c = vec4(c.rgb, c.a * m);` },
  { id: 'ai_colorpop', name: 'AI color pop', cat: 'AI', icon: 'droplet', needsMask: true, params: [P('amount', 'Amount', 0, 100, 100)],
    glsl: `vec4 c = texture(u_tex, uv); float L = dot(c.rgb, vec3(0.299,0.587,0.114)); float m = maskAt(uv); out_c = vec4(mix(mix(c.rgb, vec3(L), p_amount/100.0), c.rgb, m), c.a);` },
  { id: 'ai_glow', name: 'AI subject glow', cat: 'AI', icon: 'sparkles', needsMask: true, params: [C('color', 'Color', '#4fd1ff'), P('size', 'Size', 1, 40, 12), P('intensity', 'Intensity', 0, 200, 110)],
    glsl: `
      vec4 c = texture(u_tex, uv); float m = maskAt(uv); float acc = 0.0; float ws = 0.0;
      for (int y = -4; y <= 4; y++) for (int x = -4; x <= 4; x++) { vec2 o = vec2(float(x), float(y)) * p_size / 4.0 / res; float w = exp(-float(x*x+y*y)/10.0); acc += maskAt(uv + o) * w; ws += w; }
      float halo = clamp(acc / ws - m * 0.9, 0.0, 1.0) * p_intensity / 100.0; out_c = vec4(c.rgb + p_color * halo, c.a);` },
  { id: 'ai_spotlight', name: 'AI spotlight', cat: 'AI', icon: 'lightbulb', needsMask: true, params: [P('dim', 'Dim background', 0, 100, 60)],
    glsl: `vec4 c = texture(u_tex, uv); float m = maskAt(uv); out_c = vec4(c.rgb * mix(1.0 - p_dim/100.0 * 0.85, 1.0, m), c.a);` },
];
export const effectById = (id) => EFFECTS.find((e) => e.id === id);
export function defaultParams(fx) { return Object.fromEntries(fx.params.map((p) => [p.id, p.value])); }

/** One-click looks that stack several effects (Effects presets). */
/** Starting strengths for AI effects, for people who told Enterprise the look they usually go for ('balanced' = the defaults). */
export const AI_LOOKS = {
  ai_bgblur: { subtle: { radius: 8 }, strong: { radius: 34 } },
  ai_colorpop: { subtle: { amount: 55 } },
  ai_glow: { subtle: { size: 7, intensity: 70 }, strong: { size: 20, intensity: 165 } },
  ai_spotlight: { subtle: { dim: 35 }, strong: { dim: 82 } },
};

/** Starting points for the green screen (Chroma key) effect: they set its sliders, which can be changed after. */
export const KEY_PRESETS = [
  { id: 'studio', name: 'Even studio screen', tip: 'A smooth, evenly lit screen: the finest edges', params: { gamma: 50, clean: 6, solid: 8, denoise: 20, despot: 1, feather: 0.5, shrink: 0, plate: true } },
  { id: 'uneven', name: 'Home or uneven screen', tip: 'Wrinkles, shadows, dark corners or a cheap backdrop', params: { gamma: 55, clean: 16, solid: 14, denoise: 55, despot: 3, feather: 0.5, shrink: 0, plate: true } },
  { id: 'hair', name: 'Hair and fine detail', tip: 'Keeps wispy hair, fur, motion blur and see-through things', params: { gamma: 42, clean: 4, solid: 8, denoise: 30, despot: 0, feather: 0, shrink: 0, plate: true } },
  { id: 'hard', name: 'Hard edges (objects, graphics)', tip: 'Crisp, solid cut-outs for products, logos and screens', params: { gamma: 60, clean: 25, solid: 30, denoise: 40, despot: 4, feather: 1, shrink: 0.5, plate: true } },
];

export const EFFECT_PRESETS = [
  { id: 'cyberpunk', name: 'Cyberpunk', stack: [['huecycle', { speed: 0, shift: 300 }], ['glow', { threshold: 55, intensity: 140, radius: 14, color: '#ff4fd8' }], ['rgbsplit', { amount: 18 }], ['scanlines', { amount: 25, density: 360 }]], grade: { contrast: 20, shadowTint: 265, shadowAmt: 45, highlightTint: 185, highlightAmt: 30 } },
  { id: 'dreamy', name: 'Dreamy', stack: [['glow', { threshold: 45, intensity: 90, radius: 20, color: '#ffe8f0' }], ['lightleak', { color: '#ffb38a', intensity: 35 }]], grade: { exposure: 0.15, contrast: -12, saturation: -10, fade: 18 } },
  { id: 'retro-vhs', name: 'Retro VHS', stack: [['vhs', { amount: 70 }], ['grain', { amount: 20 }], ['vignette', { amount: 40 }]], grade: { saturation: -15, fade: 12, temperature: 10 } },
  { id: 'horror', name: 'Horror', stack: [['bw', { amount: 70, contrast: 40 }], ['shake', { intensity: 10, speed: 30 }], ['vignette', { amount: 75, size: 45 }], ['grain', { amount: 35 }]], grade: { exposure: -0.35, tint: -20 } },
  { id: 'music-glitch', name: 'Music video glitch', stack: [['glitch', { amount: 55, speed: 45 }], ['rgbsplit', { amount: 30 }], ['glow', { intensity: 80 }]], grade: { contrast: 25, vibrance: 30 } },
  { id: 'silent-film', name: 'Silent film', stack: [['oldfilm', { amount: 90 }], ['grain', { amount: 35, size: 2 }]], grade: { contrast: 25 } },
  { id: 'comic', name: 'Comic book', stack: [['comic', { levels: 5, edges: 80 }]], grade: { saturation: 30, contrast: 10 } },
  { id: 'neon-glow', name: 'Neon glow', stack: [['glow', { threshold: 40, intensity: 200, radius: 18, color: '#7cf7ff' }]], grade: { exposure: -0.2, vibrance: 40 } },
];
