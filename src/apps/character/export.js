// Enterprise Character: save the character as a 3D model (.glb) that other apps and engines can use. The model
// keeps its skeleton and skin weights, its painted textures (color, roughness and a normal map made from the
// painted surface detail), hair cards with see-through tips, eyes, clothes, an animal's coat as a few
// see-through layers over its body, and its looping motions (idle, walk and run; an animal's trot too) so it can
// move in 3D and in games straight away.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons';

const IDENTITY = new THREE.Matrix4();
const KEEP = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight', 'color', 'tangent'];

/** A copy of a geometry with only what a model file needs. */
function cleanGeometry(g, keep = KEEP) {
  const out = new THREE.BufferGeometry();
  for (const k of keep) { const a = g.getAttribute(k); if (!a) continue; out.setAttribute(k, a.isInterleavedBufferAttribute ? a.clone() : new THREE.BufferAttribute(a.array.slice(), a.itemSize, a.normalized)); }
  if (g.index) out.setIndex(new THREE.BufferAttribute(g.index.array.slice(), 1));
  out.computeBoundingBox(); out.computeBoundingSphere(); return out;
}
function canvasTexture(canvas, srgb, mime) {
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = true;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; if (mime) t.userData.mimeType = mime; t.needsUpdate = true; return t;
}
/** Area of the surface and of its texture layout, to know how big one texel is on the body. */
function texelSize(g, size) {
  const P = g.getAttribute('position'), U = g.getAttribute('uv'), I = g.index; if (!P || !U || !I) return 0.001;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); let area = 0, uvArea = 0;
  for (let i = 0; i < I.count; i += 3) {
    const i0 = I.getX(i), i1 = I.getX(i + 1), i2 = I.getX(i + 2);
    a.fromBufferAttribute(P, i0); b.fromBufferAttribute(P, i1); c.fromBufferAttribute(P, i2); area += b.sub(a).cross(c.sub(a)).length() / 2;
    const u0 = U.getX(i0), v0 = U.getY(i0); uvArea += Math.abs((U.getX(i1) - u0) * (U.getY(i2) - v0) - (U.getX(i2) - u0) * (U.getY(i1) - v0)) / 2;
  }
  return uvArea > 0 ? Math.sqrt(area / (uvArea * size * size)) : 0.001;
}
/** The painted surface texture as a standard occlusion-roughness-metalness texture (red, green, blue). */
function ormOf(dataCanvas) {
  const w = dataCanvas.width, hh = dataCanvas.height; const out = document.createElement('canvas'); out.width = w; out.height = hh;
  const ctx = out.getContext('2d'); ctx.drawImage(dataCanvas, 0, 0); const img = ctx.getImageData(0, 0, w, hh); const d = img.data;
  for (let i = 0; i < d.length; i += 4) { d[i + 2] = 0; d[i + 3] = 255; } // blue held the height here; it is metalness (none) in the file
  ctx.putImageData(img, 0, 0); return out;
}
/** A tangent-space normal map from the painted height (blue channel: 0.5 + metres * 200). */
function normalFromHeight(dataCanvas, texel, strength = 1) {
  const w = dataCanvas.width, hh = dataCanvas.height; const src = dataCanvas.getContext('2d').getImageData(0, 0, w, hh).data;
  const out = document.createElement('canvas'); out.width = w; out.height = hh; const ctx = out.getContext('2d'); const img = ctx.createImageData(w, hh); const d = img.data;
  const H = (x, y) => src[(Math.min(hh - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4 + 2] / 255 / 200; // metres (blue channel)
  const k = strength / (2 * Math.max(1e-5, texel));
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    // rows run from the top (v = 1) down, so v grows upwards
    const du = (H(x + 1, y) - H(x - 1, y)) * k, dv = (H(x, y - 1) - H(x, y + 1)) * k;
    let nx = -du, ny = -dv, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const o = (y * w + x) * 4; d[o] = Math.round((nx * 0.5 + 0.5) * 255); d[o + 1] = Math.round((ny * 0.5 + 0.5) * 255); d[o + 2] = Math.round((nz * 0.5 + 0.5) * 255); d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); return out;
}

/**
 * The character in the viewer as a .glb Blob. opts: name, motions (default true), normalMaps (default true).
 */
export async function exportCharacterGLB(viewer, { name = 'Character', motions = true, normalMaps = true } = {}) {
  const S = viewer.state, baker = viewer.baker;
  if (!S.body || !S.bones.length) throw new Error('The character isn’t ready yet.');
  const safe = String(name || 'Character').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'Character';
  const root = new THREE.Group(); root.name = safe;

  // the skeleton, in the shaping pose the body was built in
  const bones = S.bones.map((b) => { const o = new THREE.Bone(); o.name = b.name; o.position.copy(b.userData.rest); o.quaternion.setFromEuler(new THREE.Euler(...b.userData.bind.map((x) => (x * Math.PI) / 180))); o.userData.bind = b.userData.bind.slice(); o.userData.rest = b.userData.rest.clone(); return o; });
  S.bones.forEach((b, i) => { const pi = S.bones.indexOf(b.parent); if (pi >= 0) bones[pi].add(bones[i]); });
  root.add(bones[0]); root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const skinned = (geo, mat, nm) => { const m = new THREE.SkinnedMesh(geo, mat); m.name = nm; root.add(m); m.bind(skeleton, IDENTITY); return m; };

  // skin with its painted color, roughness and fine detail
  const skinT = baker.targets.get('skin');
  const skinMat = new THREE.MeshStandardMaterial({ name: `${safe} skin`, roughness: 1, metalness: 0 });
  if (skinT) {
    const color = baker.canvasOf(skinT.color), data = baker.canvasOf(skinT.data);
    skinMat.map = canvasTexture(color, true, 'image/jpeg');
    skinMat.roughnessMap = skinMat.metalnessMap = skinMat.aoMap = canvasTexture(ormOf(data), false, 'image/png');
    if (normalMaps) { skinMat.normalMap = canvasTexture(skinT.normal ? baker.canvasOf(skinT.normal) : normalFromHeight(data, texelSize(S.body.geometry, data.width), 1), false, 'image/png'); skinMat.normalScale.set(1, 1); }
  } else skinMat.color.set(S.params?.skinColor || '#c78a60');
  const bodyGeo = cleanGeometry(S.body.geometry);
  skinned(bodyGeo, skinMat, 'Body');

  // clothes
  for (const c of S.clothes) {
    const t = baker.targets.get('cloth:' + c.name); const piece = c.userData.piece || {};
    const mat = new THREE.MeshStandardMaterial({ name: `${safe} ${c.name.toLowerCase()}`, roughness: 1, metalness: 0, side: piece.ownUV || piece.hang ? THREE.DoubleSide : THREE.FrontSide });
    if (t) {
      const color = baker.canvasOf(t.color), data = baker.canvasOf(t.data);
      mat.map = canvasTexture(color, true, 'image/jpeg');
      mat.roughnessMap = mat.metalnessMap = mat.aoMap = canvasTexture(ormOf(data), false, 'image/png');
      if (normalMaps) mat.normalMap = canvasTexture(t.normal ? baker.canvasOf(t.normal) : normalFromHeight(data, texelSize(c.geometry, data.width), 0.8), false, 'image/png');
    }
    skinned(cleanGeometry(c.geometry), mat, c.name);
  }

  // hair cards: fiber strips with see-through tips, colored per strand
  if (S.hair) {
    const src = viewer.mats.hair; const fiber = src.map?.image;
    const mat = new THREE.MeshStandardMaterial({ name: `${safe} hair`, vertexColors: true, roughness: 0.5, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.3, transparent: false });
    if (fiber) mat.map = canvasTexture(fiber, true, 'image/png');
    skinned(cleanGeometry(S.hair.geometry), mat, 'Hair');
  }

  // an animal's coat: a few see-through layers over the body, each strand ending at its own height (the texture's
  // alpha holds the height each strand reaches there; a layer shows what reaches past it), darker deeper in
  if (S.kind === 'animal' && S.fur?.len && S.shells?.length && skinT) addFurLayers();

  // eyes ride on their bones
  for (const e of S.eyes) {
    const bone = bones.find((b) => b.name === e.parent?.name); if (!bone) continue;
    const em = e.material; const eyeCanvas = em.userData.canvas, glowCanvas = em.userData.glowCanvas;
    const copy = (cv) => { const c2 = document.createElement('canvas'); c2.width = cv.width; c2.height = cv.height; c2.getContext('2d').drawImage(cv, 0, 0); return c2; };
    const mat = new THREE.MeshPhysicalMaterial({ name: `${safe} eye`, roughness: 0.45, metalness: 0 });
    if (eyeCanvas) mat.map = canvasTexture(copy(eyeCanvas), true, 'image/jpeg');
    if (glowCanvas && em.emissiveIntensity > 0) { mat.emissive.set(0xffffff); mat.emissiveMap = canvasTexture(copy(glowCanvas), true, 'image/png'); mat.emissiveIntensity = em.emissiveIntensity; }
    const m = new THREE.Mesh(e.geometry.clone(), mat); m.name = e.name; m.position.copy(e.position); m.quaternion.copy(e.quaternion); m.scale.copy(e.scale); bone.add(m);
    // the clear cornea over the iris (glass-like in other apps: it refracts and reflects)
    for (const c of e.children) if (c.isMesh) { const cm = new THREE.Mesh(c.geometry.clone(), new THREE.MeshPhysicalMaterial({ name: `${safe} cornea`, roughness: 0.03, metalness: 0, transmission: 1, ior: 1.376, thickness: 0.0005 })); cm.name = c.name; m.add(cm); }
  }

  // motions: sample each loop at 30 frames a second
  const clips = [];
  if (motions && viewer.poseInto && viewer.motionCycles) {
    for (const [clipName, period] of Object.entries(viewer.motionCycles())) {
      const fps = 30, n = Math.max(2, Math.round(period * fps)); const times = new Float32Array(n + 1);
      const rot = bones.map(() => new Float32Array((n + 1) * 4)); const hipsPos = new Float32Array((n + 1) * 3);
      for (let f = 0; f <= n; f++) {
        const t = (f / n) * period; times[f] = t; viewer.poseInto(bones, clipName, f === n ? 0 : t);
        bones.forEach((b, i) => b.quaternion.toArray(rot[i], f * 4)); bones[0].position.toArray(hipsPos, f * 3);
      }
      const tracks = [];
      bones.forEach((b, i) => {
        const q = rot[i]; let moves = false; for (let j = 4; j < q.length && !moves; j++) if (Math.abs(q[j] - q[j % 4]) > 1e-4) moves = true;
        // keep each step on the near side of the last, so playback never spins the long way round
        for (let f = 1; f <= n; f++) { const o = f * 4, p = o - 4; if (q[o] * q[p] + q[o + 1] * q[p + 1] + q[o + 2] * q[p + 2] + q[o + 3] * q[p + 3] < 0) for (let k = 0; k < 4; k++) q[o + k] = -q[o + k]; }
        if (moves) tracks.push(new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, q));
      });
      tracks.push(new THREE.VectorKeyframeTrack(`${bones[0].name}.position`, times, hipsPos));
      clips.push(new THREE.AnimationClip(clipName[0].toUpperCase() + clipName.slice(1), period, tracks));
    }
    viewer.poseInto(bones, 'bind', 0); root.updateMatrixWorld(true);
  }

  function addFurLayers() {
    const g = S.body.geometry, P = g.getAttribute('position'), N = g.getAttribute('normal'), n = P.count;
    const furLen = S.fur.len, furDir = S.fur.dir, U = S.furU || {};
    const lie = U.uLie?.value ?? 0.8, grav = U.uGravity?.value ?? 0.3, strandW = U.uStrandW?.value ?? 0.42;
    const color = baker.canvasOf(skinT.color), data = baker.canvasOf(skinT.data);
    const W = Math.min(2048, color.width), Hh = Math.min(2048, color.height);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh; const ctx = cv.getContext('2d'); ctx.drawImage(color, 0, 0, W, Hh);
    const img = ctx.getImageData(0, 0, W, Hh), d = img.data;
    const dcv = document.createElement('canvas'); dcv.width = W; dcv.height = Hh; const dctx = dcv.getContext('2d'); dctx.drawImage(data, 0, 0, W, Hh);
    const dd = dctx.getImageData(0, 0, W, Hh).data;
    // tufts no closer than 3 texels, so each still reads as one in the file's texture
    const dens = Math.min(U.uDensity?.value ?? 600, W / 3);
    const hash = (x, y) => { let px = (x * 0.1031) % 1, py = (y * 0.1137) % 1; if (px < 0) px += 1; if (py < 0) py += 1; const q = px * (py + 19.19) + py * (px + 19.19); px += q; py += q; return ((px + py) * px) % 1; };
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4, densK = Math.max(0, Math.min(1, (dd[o + 3] / 255 - 0.51) / 0.49));
      if (densK <= 0) { d[o + 3] = 0; continue; }
      const gx = ((x + 0.5) / W) * dens, gy = (1 - (y + 0.5) / Hh) * dens, cx = Math.floor(gx), cy = Math.floor(gy), fx = gx - cx, fy = gy - cy;
      let best = 9, rnd = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const ix = cx + i, iy = cy + j, r1 = hash(ix, iy), r2 = hash(ix + 17.31, iy + 17.31), r3 = hash(ix + 5.77, iy + 5.77);
        const dx = i + 0.1 + 0.8 * r1 - fx, dy = j + 0.1 + 0.8 * r2 - fy, q = dx * dx + dy * dy;
        if (q < best) { best = q; rnd = r3; }
      }
      // a strand's radius shrinks toward its tip: this texel stays covered up to the height where it passes
      const lenK = (0.55 + 0.45 * rnd) * densK, rel = Math.sqrt(best) / strandW;
      d[o + 3] = rel >= 1 ? 0 : Math.round(Math.min(lenK, (lenK * (1 - rel)) / 0.8) * 255);
    }
    ctx.putImageData(img, 0, 0);
    const tex = canvasTexture(cv, true, 'image/png');
    const layers = 6;
    for (let k = 1; k <= layers; k++) {
      const h = k / (layers + 1), pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const L = furLen[i], i3 = i * 3;
        pos[i3] = P.getX(i) + (N.getX(i) * h + furDir[i3] * lie * h * h) * L;
        pos[i3 + 1] = P.getY(i) + (N.getY(i) * h + furDir[i3 + 1] * lie * h * h - grav * h * h) * L;
        pos[i3 + 2] = P.getZ(i) + (N.getZ(i) * h + furDir[i3 + 2] * lie * h * h) * L;
      }
      // each layer has its own positions; the rest (directions, texture places, skin weights, triangles) is the
      // body's own, shared, so the file stores it once
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      for (const a of ['normal', 'uv', 'skinIndex', 'skinWeight']) if (bodyGeo.getAttribute(a)) geo.setAttribute(a, bodyGeo.getAttribute(a));
      if (bodyGeo.index) geo.setIndex(bodyGeo.index);
      geo.computeBoundingBox(); geo.computeBoundingSphere();
      const shade = 0.62 + 0.38 * Math.pow(h, 0.6);
      const mat = new THREE.MeshStandardMaterial({ name: `${safe} fur ${k}`, map: tex, color: new THREE.Color(shade, shade, shade), roughness: 0.85, metalness: 0, alphaTest: Math.max(0.02, h), transparent: false });
      skinned(geo, mat, 'Fur' + k);
    }
  }

  const scene = new THREE.Scene(); scene.add(root);
  const out = await new GLTFExporter().parseAsync(scene, { binary: true, animations: clips, onlyVisible: false, maxTextureSize: 4096 });
  // free the copies (the viewer keeps its own)
  root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); for (const k of ['map', 'roughnessMap', 'normalMap', 'emissiveMap', 'aoMap']) o.material[k]?.dispose(); o.material.dispose(); } });
  return new Blob([out], { type: 'model/gltf-binary' });
}
