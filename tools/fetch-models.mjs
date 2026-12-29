// Puts the AI models that come with Enterprise into vendor/models, so the installers carry them and nothing has
// to be downloaded later. Each file is checked against its size and SHA-256 below; a file that doesn't match is
// downloaded again, and the script fails if it still doesn't match.
//
// The build runs this before making the installers and the Android app. You only need it yourself to use these AI
// features from source without a connection (otherwise Enterprise downloads the same files once on first use).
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
const MEDIAPIPE = [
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

// The models src/ai/ml.js runs with Transformers.js, from Hugging Face at a fixed revision, in the folder layout
// Transformers.js reads (vendor/models/hf/<repo>/...). Only the files it loads, in the precision ml.js asks for.
const HF = [
  // Segment Anything, pruned to SlimSAM-77 (Apache-2.0): AI Select's Segment Anything engine. Full precision.
  ['Xenova/slimsam-77-uniform', '5850ab45f587c112167512ffef949107115e26a0', [
    ['config.json', 379, '6339884f168658d3ca6473b486973913fb33e84e625e06ae2dd7b4a808187419'],
    ['preprocessor_config.json', 466, '225545a743c654e3c495ec6f545a0eaba57c8ba3fbbd8483b3cb1c0fc58db517'],
    ['onnx/vision_encoder.onnx', 23276014, '9f8433273a6750b587779baa0cf5508111001bf7e7acfcf585d370139fd366d0'],
    ['onnx/prompt_encoder_mask_decoder.onnx', 16557892, 'f4514391764fbd56e08e119060d874ecd7d52994bfb1968af159e12d4943b5bb'],
  ]],
  // MODNet portrait matting (Apache-2.0): AI Select's Portrait engine. Full precision.
  ['Xenova/modnet', 'fa2fa546052fba4c08921230a26cc69a333fca12', [
    ['config.json', 83, 'e144d8af9b1f09649785c77f592a76bbc69504ae02e43700663b2a9f00d9c8a2'],
    ['preprocessor_config.json', 365, '07d83634b1fdd20142ca6e3fe55ab92b558f56d1b0f005ff3a7926f1c9e1165d'],
    ['onnx/model.onnx', 25888640, '07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9'],
  ]],
  // Whisper base (MIT, by OpenAI): on-device captions and Learn's speaking questions. 8-bit, which runs well on any CPU.
  ['onnx-community/whisper-base', '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c', [
    ['config.json', 2243, 'f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b'],
    ['generation_config.json', 3832, '61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0'],
    ['preprocessor_config.json', 339, 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d'],
    ['tokenizer.json', 2480466, '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566'],
    ['tokenizer_config.json', 282682, '2e036e4dbacfdeb7242c7d4ec4149f4a16e86026048f94d1637e3a8ee9c6a573'],
    ['onnx/encoder_model_quantized.onnx', 23201314, '5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46'],
    ['onnx/decoder_model_merged_quantized.onnx', 53693315, 'fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b'],
  ]],
];

export const MODELS = [
  ...MEDIAPIPE,
  ...HF.flatMap(([repo, rev, files]) => files.map(([f, bytes, sha256]) => ({ file: `hf/${repo}/${f}`, bytes, sha256, url: `https://huggingface.co/${repo}/resolve/${rev}/${f}` }))),
];
// Written once every Transformers.js model is in place; src/ai/ml.js reads it to know the models came with Enterprise.
const BUNDLED_LIST = path.join(dir, 'hf', 'bundled.json');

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
      const to = path.join(dir, m.file), tmp = path.join(path.dirname(to), `.${path.basename(to)}.part`);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(tmp, buf); fs.renameSync(tmp, to);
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
const keep = new Set(MODELS.map((m) => m.file.split('/').join(path.sep)));
keep.add(path.relative(dir, BUNDLED_LIST));
for (const f of fs.readdirSync(dir, { recursive: true })) {
  if (path.basename(f).startsWith('.') || !fs.statSync(path.join(dir, f)).isFile()) continue;
  if (!keep.has(f)) console.log(`note: ${f} in vendor/models is not one of Enterprise's models`);
}
if (bad) { try { fs.rmSync(BUNDLED_LIST); } catch { /* not there */ } console.error(`${bad} model file(s) missing or wrong.`); process.exit(1); }
if (!checkOnly) { fs.mkdirSync(path.dirname(BUNDLED_LIST), { recursive: true }); fs.writeFileSync(BUNDLED_LIST, JSON.stringify({ repos: HF.map(([repo]) => repo) }, null, 1) + '\n'); }
else if (!fs.existsSync(BUNDLED_LIST)) { console.error('vendor/models/hf/bundled.json is missing: run node tools/fetch-models.mjs'); process.exit(1); }
console.log(`All ${MODELS.length} model files are in vendor/models (${(MODELS.reduce((a, m) => a + m.bytes, 0) / 1e6).toFixed(1)} MB).`);
