// Puts the AI models that come with Enterprise into vendor/models, so the installers carry them and nothing has
// to be downloaded later. Each file is checked against its size and SHA-256 below; a file that doesn't match is
// downloaded again, and the script fails if it still doesn't match.
//
// The build runs this before making the installers and the Android app. You only need it yourself to try Smart
// Select from source without a connection (otherwise Enterprise downloads the same files once on first use).
//
//   node tools/fetch-models.mjs          get the missing models
//   node tools/fetch-models.mjs --check  only check them (exit code 1 if any is missing or wrong)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'vendor', 'models');

// Google's MediaPipe models (Apache-2.0), used by Enterprise Smart Select (src/vision/smartselect.js).
export const MODELS = [
  {
    file: 'efficientdet_lite0.tflite', bytes: 7254339, sha256: '4b59100025bea1235a84c1038879a6cccc9f6c49f5e41144e91e74d99e780993',
    url: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
  },
  {
    file: 'efficientdet_lite2.tflite', bytes: 7515971, sha256: 'b3f50554cb0ea559e90328845f7d9ba4d13c8bff372914d24e06bc8bb72fa896',
    url: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/int8/1/efficientdet_lite2.tflite',
  },
  {
    file: 'interactive_segmentation.task', bytes: 30525312, sha256: '38431bc66b883404e8397f74c3579404315b9b52b04a46c6346fe906a7309b03',
    url: 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter_v2/magic_touch/int8/1/interactive_segmentation.task',
  },
];

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const good = (m, buf) => buf.length === m.bytes && sha(buf) === m.sha256;
const have = (m) => { const p = path.join(dir, m.file); return fs.existsSync(p) && good(m, fs.readFileSync(p)); };

async function download(m) {
  let last = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(m.url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length !== m.bytes) throw new Error(`got ${buf.length} bytes, expected ${m.bytes}`);
      const got = sha(buf); if (got !== m.sha256) throw new Error(`SHA-256 ${got} does not match`);
      const tmp = path.join(dir, `.${m.file}.part`);
      fs.writeFileSync(tmp, buf); fs.renameSync(tmp, path.join(dir, m.file));
      return;
    } catch (e) {
      last = e; console.log(`  ${m.file}: attempt ${attempt} failed (${e.message})`);
      if (attempt < 4) await new Promise((r) => setTimeout(r, attempt * 4000));
    }
  }
  throw new Error(`${m.file} could not be downloaded: ${last?.message}`);
}

const checkOnly = process.argv.includes('--check');
fs.mkdirSync(dir, { recursive: true });
let bad = 0;
for (const m of MODELS) {
  if (have(m)) { console.log(`ok   ${m.file} (${(m.bytes / 1e6).toFixed(1)} MB)`); continue; }
  if (checkOnly) { console.log(`MISSING OR WRONG  ${m.file}`); bad++; continue; }
  console.log(`get  ${m.file} (${(m.bytes / 1e6).toFixed(1)} MB)`);
  try { await download(m); console.log(`ok   ${m.file}`); } catch (e) { console.error(`FAIL ${e.message}`); bad++; }
}
const keep = new Set(MODELS.map((m) => m.file));
for (const f of fs.readdirSync(dir)) if (!keep.has(f) && !f.startsWith('.')) console.log(`note: ${f} in vendor/models is not one of Enterprise's models`);
if (bad) { console.error(`${bad} model file(s) missing or wrong.`); process.exit(1); }
console.log(`All ${MODELS.length} models are in vendor/models (${(MODELS.reduce((a, m) => a + m.bytes, 0) / 1e6).toFixed(1)} MB).`);
