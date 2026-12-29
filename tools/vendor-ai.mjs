// Puts the on-device AI runtime into vendor/transformers: Transformers.js (Apache-2.0) and the ONNX Runtime Web
// files it runs models with (MIT, one WebAssembly build that does both CPU and WebGPU). src/ai/ml.js loads them from
// there, so no code is ever fetched from the internet. tools/vendor.mjs runs this; you can also run it on its own:
//
//   node tools/vendor-ai.mjs
//
// The files come straight from the npm package, which is not installed as a dependency on purpose: it would pull in
// native Node modules (onnxruntime-node, sharp) that the app never uses. npm checks the package against the
// registry's integrity hash when it downloads it. The models themselves are put in place by tools/fetch-models.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const TRANSFORMERS_VERSION = '3.7.5';
const FILES = ['transformers.min.js', 'ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dest = path.join(root, 'vendor', 'transformers');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'enterprise-transformers-'));
try {
  const win = process.platform === 'win32';
  execFileSync(win ? 'npm.cmd' : 'npm', ['pack', `@huggingface/transformers@${TRANSFORMERS_VERSION}`, '--pack-destination', tmp, '--silent'], { stdio: ['ignore', 'ignore', 'inherit'], shell: win });
  const tgz = fs.readdirSync(tmp).find((f) => f.endsWith('.tgz'));
  if (!tgz) throw new Error('npm pack did not produce the package');
  execFileSync('tar', ['-xzf', path.join(tmp, tgz), '-C', tmp]);
  fs.mkdirSync(dest, { recursive: true });
  for (const f of FILES) {
    const from = path.join(tmp, 'package', 'dist', f);
    if (f.endsWith('.wasm')) fs.copyFileSync(from, path.join(dest, f));
    else fs.writeFileSync(path.join(dest, f), fs.readFileSync(from, 'utf8').replace(/\n?\/\/# sourceMappingURL=.*\s*$/, '\n'));
  }
  fs.copyFileSync(path.join(tmp, 'package', 'LICENSE'), path.join(root, 'tools', 'licenses', 'transformers-js-LICENSE.txt'));
  for (const f of FILES) console.log(String(Math.round(fs.statSync(path.join(dest, f)).size / 1024)).padStart(6), 'KB  transformers/' + f);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
