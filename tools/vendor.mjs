// Re-creates everything in /vendor from npm packages.
// You never need to run this to USE Enterprise: the vendored files are committed.
// Run `npm install && npm run vendor` only when upgrading a library.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const nm = (p) => path.join(root, 'node_modules', p);
const out = (p) => path.join(root, 'vendor', p);
fs.mkdirSync(out('three'), { recursive: true });
fs.mkdirSync(out('fonts'), { recursive: true });

// ---- three.js core (ESM, already minified) ----
for (const f of ['three.module.min.js', 'three.core.min.js']) {
  fs.copyFileSync(nm('three/build/' + f), out('three/' + f));
}
fs.copyFileSync(nm('three/examples/fonts/helvetiker_bold.typeface.json'), out('three/helvetiker_bold.typeface.json'));

// ---- three.js addons bundled into one ESM file (three stays external) ----
const addonsEntry = `
export { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
export { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
export { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
export { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
export { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
export { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
export { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
export { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
export { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
export { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
export { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
export { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
export { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
export { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
export { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
export { Sky } from 'three/examples/jsm/objects/Sky.js';
export { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
export { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
export { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
export { TeapotGeometry } from 'three/examples/jsm/geometries/TeapotGeometry.js';
export { mergeVertices, mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
export { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
`;
const tmpEntry = path.join(root, 'tools', '.addons-entry.mjs');
fs.writeFileSync(tmpEntry, addonsEntry);
await build({
  entryPoints: [tmpEntry], bundle: true, format: 'esm', minify: true, outfile: out('three/addons.js'),
  nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning',
  plugins: [{ name: 'three-external', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', external: true })); } }],
});
fs.unlinkSync(tmpEntry);

// ---- CodeMirror 6 bundled into one ESM file ----
const cmEntry = `
export { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightSpecialChars, placeholder, ViewPlugin, Decoration } from '@codemirror/view';
export { EditorState, Compartment, StateEffect, StateField, EditorSelection } from '@codemirror/state';
export { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo, toggleComment } from '@codemirror/commands';
export { syntaxHighlighting, defaultHighlightStyle, indentOnInput, bracketMatching, foldGutter, foldKeymap, StreamLanguage, HighlightStyle, indentUnit, LanguageSupport } from '@codemirror/language';
export { searchKeymap, highlightSelectionMatches, openSearchPanel } from '@codemirror/search';
export { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap, acceptCompletion } from '@codemirror/autocomplete';
export { lintGutter, linter, lintKeymap } from '@codemirror/lint';
export { tags } from '@lezer/highlight';
export { oneDark, oneDarkTheme, oneDarkHighlightStyle } from '@codemirror/theme-one-dark';
export { javascript } from '@codemirror/lang-javascript';
export { python } from '@codemirror/lang-python';
export { html } from '@codemirror/lang-html';
export { css } from '@codemirror/lang-css';
export { json } from '@codemirror/lang-json';
export { markdown } from '@codemirror/lang-markdown';
export { cpp } from '@codemirror/lang-cpp';
export { java } from '@codemirror/lang-java';
export { rust } from '@codemirror/lang-rust';
export { sql } from '@codemirror/lang-sql';
export { php } from '@codemirror/lang-php';
export { xml } from '@codemirror/lang-xml';
export { go } from '@codemirror/lang-go';
export { yaml } from '@codemirror/lang-yaml';
export { shell } from '@codemirror/legacy-modes/mode/shell';
export { ruby } from '@codemirror/legacy-modes/mode/ruby';
export { lua } from '@codemirror/legacy-modes/mode/lua';
export { swift } from '@codemirror/legacy-modes/mode/swift';
export { csharp, kotlin, scala, dart, objectiveC } from '@codemirror/legacy-modes/mode/clike';
export { haskell } from '@codemirror/legacy-modes/mode/haskell';
export { perl } from '@codemirror/legacy-modes/mode/perl';
export { r } from '@codemirror/legacy-modes/mode/r';
export { powerShell } from '@codemirror/legacy-modes/mode/powershell';
export { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
export { toml } from '@codemirror/legacy-modes/mode/toml';
export { julia } from '@codemirror/legacy-modes/mode/julia';
export { fSharp, oCaml } from '@codemirror/legacy-modes/mode/mllike';
export { d } from '@codemirror/legacy-modes/mode/d';
export { crystal } from '@codemirror/legacy-modes/mode/crystal';
export { elm } from '@codemirror/legacy-modes/mode/elm';
export { verilog } from '@codemirror/legacy-modes/mode/verilog';
export { vhdl } from '@codemirror/legacy-modes/mode/vhdl';
export { octave } from '@codemirror/legacy-modes/mode/octave';
export { shader } from '@codemirror/legacy-modes/mode/clike';
export { erlang } from '@codemirror/legacy-modes/mode/erlang';
export { clojure } from '@codemirror/legacy-modes/mode/clojure';
export { fortran } from '@codemirror/legacy-modes/mode/fortran';
export { pascal } from '@codemirror/legacy-modes/mode/pascal';
export { groovy } from '@codemirror/legacy-modes/mode/groovy';
export { vb } from '@codemirror/legacy-modes/mode/vb';
export { commonLisp } from '@codemirror/legacy-modes/mode/commonlisp';
export { scheme } from '@codemirror/legacy-modes/mode/scheme';
export { cmake } from '@codemirror/legacy-modes/mode/cmake';
export { nginx } from '@codemirror/legacy-modes/mode/nginx';
export { diff } from '@codemirror/legacy-modes/mode/diff';
`;
const cmTmp = path.join(root, 'tools', '.cm-entry.mjs');
fs.writeFileSync(cmTmp, cmEntry);
await build({ entryPoints: [cmTmp], bundle: true, format: 'esm', minify: true, outfile: out('codemirror.js'), nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning' });
fs.unlinkSync(cmTmp);

// ---- Official Anthropic SDK (used for bring-your-own-key Claude access) ----
const sdkTmp = path.join(root, 'tools', '.sdk-entry.mjs');
fs.writeFileSync(sdkTmp, `export { default } from '@anthropic-ai/sdk';\nexport * from '@anthropic-ai/sdk';\n`);
await build({ entryPoints: [sdkTmp], bundle: true, format: 'esm', minify: true, platform: 'browser', outfile: out('anthropic-sdk.js'), nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning' });
fs.unlinkSync(sdkTmp);

// ---- Game runtime bundle: three.js + the addons games need, as one classic script (global __T) ----
// Lets exported games and the sandboxed Play window run without import maps or a server.
const gameTmp = path.join(root, 'tools', '.three-game-entry.mjs');
fs.writeFileSync(gameTmp, `export * from 'three';
export { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
export { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
export { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
export { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
export { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
export { TeapotGeometry } from 'three/examples/jsm/geometries/TeapotGeometry.js';
export { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
export { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
export { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
export { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
export { Sky } from 'three/examples/jsm/objects/Sky.js';
export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
export { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
export { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
`);
await build({ entryPoints: [gameTmp], bundle: true, format: 'iife', globalName: '__T', minify: true, platform: 'browser', outfile: out('three/three-game.js'), nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning', legalComments: 'none', banner: { js: '/* three.js (MIT License, Copyright 2010-2024 three.js authors) bundled for Enterprise Engine games */' } });
fs.unlinkSync(gameTmp);

// ---- MediaPipe vision (Apache-2.0): runs Smart Select's detector and promptable segmenter in a worker ----
// Only the ES-module build of the runtime is needed (the selection worker is a module worker).
fs.mkdirSync(out('mediapipe/wasm'), { recursive: true });
fs.writeFileSync(out('mediapipe/vision_bundle.mjs'), fs.readFileSync(nm('@mediapipe/tasks-vision/vision_bundle.mjs'), 'utf8').replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n'));
for (const f of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) fs.copyFileSync(nm('@mediapipe/tasks-vision/wasm/' + f), out('mediapipe/wasm/' + f));

// ---- Mediabunny (MPL-2.0): reads and writes video files with the browser's own codecs (Video export) ----
// Copied unmodified, as the MPL asks; its license notice stays at the top of the file.
fs.writeFileSync(out('mediabunny.js'), fs.readFileSync(nm('mediabunny/dist/bundles/mediabunny.min.mjs'), 'utf8').replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n'));

// ---- Fonts ----
fs.copyFileSync(nm('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'), out('fonts/inter.woff2'));
fs.copyFileSync(nm('@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2'), out('fonts/inter-ext.woff2'));
fs.copyFileSync(nm('@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2'), out('fonts/jetbrains-mono.woff2'));
// Design fonts (Design, Presents, Photo, Video, Effects): the list lives in src/core/fonts.js.
const { FONTS } = await import(pathToFileURL(path.join(root, 'src/core/fonts.js')).href);
fs.mkdirSync(out('fonts/design'), { recursive: true });
for (const f of FONTS.filter((x) => x.pkg)) fs.copyFileSync(nm(f.pkg + '/files/' + f.src), out('fonts/' + f.file));

// ---- Icons (Lucide, ISC) -> compact data module ----
await import('./icons.mjs');

// ---- Licenses ----
const lic = [
  ['three.js (MIT)', 'three/LICENSE'],
  ['CodeMirror (MIT)', '@codemirror/view/LICENSE'],
  ['Anthropic TypeScript SDK (MIT)', '@anthropic-ai/sdk/LICENSE'],
  ['Lucide icons (ISC)', 'lucide/LICENSE'],
  ['Inter font (OFL-1.1)', '@fontsource-variable/inter/LICENSE'],
  ['JetBrains Mono font (OFL-1.1)', '@fontsource-variable/jetbrains-mono/LICENSE'],
  ...FONTS.filter((f) => f.pkg).map((f) => [`${f.family} font (${JSON.parse(fs.readFileSync(nm(f.pkg + '/package.json'), 'utf8')).license})`, f.pkg + '/LICENSE']),
  ['node-llama-cpp (MIT) - runs local AI models with llama.cpp (MIT)', 'node-llama-cpp/LICENSE'],
  ['Electron (MIT)', 'electron/LICENSE'],
  ['MediaPipe Tasks Vision (Apache-2.0) - Smart Select detection and segmentation', '@mediapipe/tasks-vision/LICENSE'],
  ['Mediabunny (MPL-2.0) - video file reading and writing for Video export. Source: https://github.com/Vanilagy/mediabunny', 'mediabunny/LICENSE'],
].map(([title, p]) => `==== ${title} ====\n` + (fs.existsSync(nm(p)) ? fs.readFileSync(nm(p), 'utf8') : '(see package)') + '\n').join('\n');
fs.writeFileSync(out('LICENSES.txt'), lic);

for (const f of fs.readdirSync(out('.'), { recursive: true })) {
  const p = out(f); if (fs.statSync(p).isFile()) console.log(String(Math.round(fs.statSync(p).size / 1024)).padStart(6), 'KB ', f);
}
