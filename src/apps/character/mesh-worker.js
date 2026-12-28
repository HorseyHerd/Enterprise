// Enterprise Character: builds characters away from the page so sliders stay smooth. The page sends the
// settings; this sends back the body (and hair and clothes, or an animal's fur) as arrays ready for three.js.
import { buildHuman, hairlineOf } from './human.js';
import { fillHuman } from './params.js';
import { buildMesh, vertexAO } from './mesher.js';
import { buildHair } from './hair.js';
import { buildClothes } from './clothing.js';
import { buildAnimal, furField } from './animals.js';
import { fillAnimal } from './animal-params.js';

let last = null; // the last body: { key, scene, marks, mesh }
const shapeKey = (kind, params, quality) => JSON.stringify([kind, quality, params]);

function bodyOf(kind, params, quality) {
  const key = shapeKey(kind, params, quality);
  if (last && last.key === key) return last;
  let built;
  if (kind === 'animal') built = buildAnimal(fillAnimal(params));
  else built = buildHuman(fillHuman(params));
  const mesh = buildMesh(built.scene, { quality, atlas: quality === 0 ? 1024 : 2048 });
  last = { key, scene: built.scene, marks: built.marks, mesh };
  return last;
}
const transfers = (obj, list = []) => { if (!obj) return list; for (const v of Object.values(obj)) if (ArrayBuffer.isView(v)) list.push(v.buffer); return list; };

self.onmessage = async (e) => {
  const m = e.data; const t0 = performance.now();
  try {
    const { kind = 'human', params = {}, shape = params, quality = 1, want = {} } = m;
    const body = bodyOf(kind, shape, quality);
    const msg = { id: m.id, marks: body.marks, bones: body.scene.bones, parts: body.scene.parts.map((p) => p.name), slots: body.scene.slots, stats: body.mesh.stats };
    // the page gets its own copy of the body's arrays; this keeps the original for later hair or clothes
    if (want.mesh !== false) { const { ev, ...mesh } = body.mesh; msg.mesh = cloneArrays(mesh); }
    const full = kind === 'human' ? fillHuman(params) : kind === 'animal' ? fillAnimal(params) : params;
    if (kind === 'human') msg.marks = { ...body.marks, hairline: hairlineOf(full) }; // the hairline is not part of the body's shape
    const marks = msg.marks;
    // an animal's coat: how long the fur is at each point and which way it lies
    if (kind === 'animal' && (want.hair || want.mesh !== false)) msg.fur = furField(body.mesh, body.scene, marks, full);
    // hair can be lighter than the body (while a slider is dragged) or denser (High detail)
    else if (want.hair) msg.hair = buildHair(full, marks, body.mesh.ev, body.scene.bones, { quality: m.hairQuality ?? Math.min(quality, 1) });
    if (want.clothes && kind === 'human') {
      msg.clothes = buildClothes(full, body.mesh, body.scene, marks);
      // creases where cloth meets the body (armpits, the crotch, under a collar) are shaded too
      for (const c of msg.clothes) if (c && c.position && c.normal) {
        c.ao = vertexAO(c.position, c.normal, body.mesh.ev, body.scene.size || 1.75);
        if (c.aoFrom) { for (let i = 0; i < c.ao.length; i++) c.ao[i] = c.ao[c.aoFrom[i]]; delete c.aoFrom; }
      }
    }
    msg.ms = Math.round(performance.now() - t0);
    const list = transfers(msg.mesh); transfers(msg.hair, list); transfers(msg.fur, list); for (const c of msg.clothes || []) transfers(c, list);
    self.postMessage(msg, uniq(list));
  } catch (err) {
    self.postMessage({ id: m.id, error: String(err?.stack || err?.message || err) });
  }
};
function cloneArrays(o) { const r = {}; for (const [k, v] of Object.entries(o)) r[k] = ArrayBuffer.isView(v) ? v.slice() : v; return r; }
const uniq = (a) => [...new Set(a)];
