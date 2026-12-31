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
export { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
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
export { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
export { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
export { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
export { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
export { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
export { RenderPixelatedPass } from 'three/examples/jsm/postprocessing/RenderPixelatedPass.js';
export { SimplifyModifier } from 'three/examples/jsm/modifiers/SimplifyModifier.js';
`;
const tmpEntry = path.join(root, 'tools', '.addons-entry.mjs');
fs.writeFileSync(tmpEntry, addonsEntry);
await build({
  entryPoints: [tmpEntry], bundle: true, format: 'esm', minify: true, outfile: out('three/addons.js'),
  nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning',
  plugins: [{ name: 'three-external', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', external: true })); } }],
});
fs.unlinkSync(tmpEntry);

// ---- Photoreal renderer for Enterprise 3D: three-gpu-pathtracer + three-mesh-bvh (both MIT), loaded only when used ----
// three-gpu-pathtracer 0.0.23 is the last version for this three.js (later ones need r187 or newer).
const ptEntry = path.join(root, 'tools', '.pathtracer-entry.mjs');
fs.writeFileSync(ptEntry, `export { WebGLPathTracer, PhysicalCamera, PhysicalSpotLight, ShapedAreaLight, BlurredEnvMapGenerator, GradientEquirectTexture, DenoiseMaterial } from 'three-gpu-pathtracer';\n`);
await build({
  entryPoints: [ptEntry], bundle: true, format: 'esm', minify: true, outfile: out('three/pathtracer.js'), legalComments: 'eof',
  nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning',
  plugins: [{ name: 'three-external', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', external: true })); } }],
});
fs.unlinkSync(ptEntry);
// Fast ray tests on the graphics card for Enterprise Texture's map baking (ambient occlusion, edges, thickness,
// details from a high-poly model): three-mesh-bvh (MIT), loaded only when maps are baked.
const bvhEntry = path.join(root, 'tools', '.bvh-entry.mjs');
fs.writeFileSync(bvhEntry, `export { MeshBVH, MeshBVHUniformStruct, FloatVertexAttributeTexture, BVHShaderGLSL, SAH, acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';\n`);
await build({
  entryPoints: [bvhEntry], bundle: true, format: 'esm', minify: true, outfile: out('three/bvh.js'), legalComments: 'eof',
  nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning',
  plugins: [{ name: 'three-external', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', external: true })); } }],
});
fs.unlinkSync(bvhEntry);
// More 3D file formats for importing and exporting in Enterprise 3D and Engine, loaded only when such a file is used.
// Every format is turned into GLB when it is imported, so games never need these.
const fmtEntry = path.join(root, 'tools', '.formats-entry.mjs');
fs.writeFileSync(fmtEntry, `export { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
export { TDSLoader } from 'three/examples/jsm/loaders/TDSLoader.js';
export { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
export { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
export { USDZLoader } from 'three/examples/jsm/loaders/USDZLoader.js';
export { VOXLoader, VOXMesh } from 'three/examples/jsm/loaders/VOXLoader.js';
export { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js';
export { LWOLoader } from 'three/examples/jsm/loaders/LWOLoader.js';
export { AMFLoader } from 'three/examples/jsm/loaders/AMFLoader.js';
export { PCDLoader } from 'three/examples/jsm/loaders/PCDLoader.js';
export { VRMLLoader } from 'three/examples/jsm/loaders/VRMLLoader.js';
export { KMZLoader } from 'three/examples/jsm/loaders/KMZLoader.js';
export { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
export { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js';
export { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
export { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
export { PLYExporter } from 'three/examples/jsm/exporters/PLYExporter.js';
export { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js';
export { unzipSync, zipSync, strToU8, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js';
`);
await build({
  entryPoints: [fmtEntry], bundle: true, format: 'esm', minify: true, outfile: out('three/formats.js'), legalComments: 'eof',
  nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning', banner: { js: '/* three.js loaders and exporters (MIT License, Copyright 2010-2024 three.js authors), with fflate (MIT), chevrotain (Apache-2.0) and the meshoptimizer decoder (MIT) */' },
  plugins: [{ name: 'three-external', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', external: true })); } }],
});
fs.unlinkSync(fmtEntry);
// The Draco decoder (compressed glTF meshes) as WebAssembly, read from this folder by DRACOLoader.
fs.mkdirSync(out('three/draco'), { recursive: true });
for (const f of ['draco_decoder.wasm', 'draco_wasm_wrapper.js']) fs.copyFileSync(nm('three/examples/jsm/libs/draco/gltf/' + f), out('three/draco/' + f));

// HDR and EXR images (image-based lighting) and soft rectangular lights, also loaded only when a scene uses them.
const hdrEntry = path.join(root, 'tools', '.hdr-entry.mjs');
fs.writeFileSync(hdrEntry, `export { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
export { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
export { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
`);
await build({
  entryPoints: [hdrEntry], bundle: true, format: 'esm', minify: true, outfile: out('three/render-extras.js'), legalComments: 'eof',
  nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning',
  plugins: [{ name: 'three-external', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', external: true })); } }],
});
// The same extras as one classic script for exported games (global __TX), using the game's own three.js (global __T).
await build({
  entryPoints: [hdrEntry], bundle: true, format: 'iife', globalName: '__TX', minify: true, outfile: out('three/render-extras-game.js'), legalComments: 'none',
  nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning', banner: { js: '/* three.js addons (MIT License, Copyright 2010-2024 three.js authors) */' },
  plugins: [{ name: 'three-global', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', namespace: 'three-global' })); b.onLoad({ filter: /.*/, namespace: 'three-global' }, () => ({ contents: 'module.exports = window.__T;', loader: 'js' })); } }],
});
fs.unlinkSync(hdrEntry);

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

// ---- Blockly (block coding in Enterprise Code), bundled into one ESM file ----
const blocklyTmp = path.join(root, 'tools', '.blockly-entry.mjs');
fs.writeFileSync(blocklyTmp, `import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as En from 'blockly/msg/en';
import { javascriptGenerator, Order } from 'blockly/javascript';
import { pythonGenerator, Order as PythonOrder } from 'blockly/python';
Blockly.setLocale(En);
export { Blockly, javascriptGenerator, Order, pythonGenerator, PythonOrder };
`);
await build({ entryPoints: [blocklyTmp], bundle: true, format: 'esm', minify: true, platform: 'browser', outfile: out('blockly.js'), nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning' });
fs.unlinkSync(blocklyTmp);
// its cursors, icons and sounds, so nothing is fetched from the internet
fs.mkdirSync(out('blockly-media'), { recursive: true });
for (const f of fs.readdirSync(nm('blockly/media'))) fs.copyFileSync(nm('blockly/media/' + f), out('blockly-media/' + f));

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
export { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
export { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
export { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
export { RenderPixelatedPass } from 'three/examples/jsm/postprocessing/RenderPixelatedPass.js';
export { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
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

// ---- Rapier (Apache-2.0): real physics for Enterprise Engine games, as one classic script (global RAPIER) ----
// The compat build carries its WebAssembly inside the script, so games and the Play window need no extra files.
fs.mkdirSync(out('rapier'), { recursive: true });
const rapierTmp = path.join(root, 'tools', '.rapier-entry.mjs');
fs.writeFileSync(rapierTmp, `export * from '@dimforge/rapier3d-compat';\n`);
await build({ entryPoints: [rapierTmp], bundle: true, format: 'iife', globalName: 'RAPIER', minify: true, platform: 'browser', outfile: out('rapier/rapier-game.js'), nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning', legalComments: 'none', banner: { js: `/* Rapier physics engine ${JSON.parse(fs.readFileSync(nm('@dimforge/rapier3d-compat/package.json'), 'utf8')).version} (Apache-2.0, https://rapier.rs) bundled for Enterprise Engine games */` } });
fs.unlinkSync(rapierTmp);

// ---- MediaPipe vision (Apache-2.0): runs Smart Select's detector and promptable segmenter in a worker ----
// Only the ES-module build of the runtime is needed (the selection worker is a module worker).
fs.mkdirSync(out('mediapipe/wasm'), { recursive: true });
fs.writeFileSync(out('mediapipe/vision_bundle.mjs'), fs.readFileSync(nm('@mediapipe/tasks-vision/vision_bundle.mjs'), 'utf8').replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n'));
for (const f of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) fs.copyFileSync(nm('@mediapipe/tasks-vision/wasm/' + f), out('mediapipe/wasm/' + f));

// ---- Transformers.js (Apache-2.0) + ONNX Runtime Web (MIT): runs the on-device AI models of src/ai/ml.js ----
// Segment Anything, portrait cut-out and Whisper captions. Taken from the npm package by tools/vendor-ai.mjs; the
// models themselves come with the installers too (tools/fetch-models.mjs).
await import('./vendor-ai.mjs');

// ---- Mediabunny (MPL-2.0): reads and writes video files with the browser's own codecs (Video export) ----
// Copied unmodified, as the MPL asks; its license notice stays at the top of the file.
fs.writeFileSync(out('mediabunny.js'), fs.readFileSync(nm('mediabunny/dist/bundles/mediabunny.min.mjs'), 'utf8').replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n'));

// ---- PDF (Enterprise PDF) ----
// pdf.js (Apache-2.0) shows pages, text and forms; its character maps, standard fonts, image decoders (wasm) and
// color profile come along so every kind of PDF displays. The PDF scripting engine (quickjs) is left out on purpose:
// Enterprise never runs JavaScript from inside a PDF.
const pj = (p) => nm('pdfjs-dist/' + p);
for (const d of ['pdfjs/cmaps', 'pdfjs/standard_fonts', 'pdfjs/wasm', 'pdfjs/iccs']) fs.mkdirSync(out(d), { recursive: true });
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) fs.writeFileSync(out('pdfjs/' + f), fs.readFileSync(pj('build/' + f), 'utf8').replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n'));
for (const d of ['cmaps', 'standard_fonts', 'iccs']) for (const f of fs.readdirSync(pj(d))) fs.copyFileSync(pj(d + '/' + f), out('pdfjs/' + d + '/' + f));
for (const f of fs.readdirSync(pj('wasm'))) if (!/quickjs|nowasm/i.test(f)) fs.copyFileSync(pj('wasm/' + f), out('pdfjs/wasm/' + f));
// @cantoo/pdf-lib (MIT, a maintained pdf-lib fork with password support) saves changes into PDF files; its ESM build is self-contained.
fs.writeFileSync(out('pdf-lib.js'), fs.readFileSync(nm('@cantoo/pdf-lib/dist/pdf-lib.esm.min.js'), 'utf8').replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n'));
// fontkit (MIT) lets saved PDFs carry text in any language (embeds a font); loaded only when that is needed.
await build({ entryPoints: [nm('@pdf-lib/fontkit/dist/fontkit.es.js')], bundle: true, format: 'esm', minify: true, platform: 'browser', outfile: out('fontkit.js'), nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning' });

// ---- VexFlow (MIT): engraves sheet music and tablature for Enterprise Music's part export ----
// The Bravura build draws every music symbol as a path, so the printed PDF needs no music font installed.
const vfTmp = path.join(root, 'tools', '.vexflow-entry.mjs');
fs.writeFileSync(vfTmp, `export * from 'vexflow/bravura';\n`);
await build({ entryPoints: [vfTmp], bundle: true, format: 'esm', minify: true, platform: 'browser', outfile: out('vexflow.js'), nodePaths: [path.join(root, 'node_modules')], logLevel: 'warning' });
fs.unlinkSync(vfTmp);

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
  ['three-gpu-pathtracer (MIT) - the photoreal renderer in Enterprise 3D. Source: https://github.com/gkjohnson/three-gpu-pathtracer', 'three-gpu-pathtracer/LICENSE'],
  ['three-mesh-bvh (MIT) - fast ray tests for the photoreal renderer and for baking maps in Enterprise Texture. Source: https://github.com/gkjohnson/three-mesh-bvh', 'three-mesh-bvh/LICENSE'],
  ['CodeMirror (MIT)', '@codemirror/view/LICENSE'],
  ['Draco 3D data compression decoder (Apache-2.0) - reads compressed glTF meshes on import. Copyright Google LLC. Source: https://github.com/google/draco', 'file:tools/licenses/apache-2.0.txt'],
  ['meshoptimizer decoder (MIT) - reads compressed glTF meshes on import. Copyright (C) 2016-2022, Arseny Kapoulkine. Source: https://github.com/zeux/meshoptimizer', 'text:MIT License\n\nCopyright (c) 2016-2022 Arseny Kapoulkine\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.'],
  ['Chevrotain (Apache-2.0) - the parser the three.js VRML loader uses, bundled in vendor/three/formats.js. Source: https://github.com/Chevrotain/chevrotain', 'file:tools/licenses/apache-2.0.txt'],
  ['Anthropic TypeScript SDK (MIT)', '@anthropic-ai/sdk/LICENSE'],
  ['Lucide icons (ISC)', 'lucide/LICENSE'],
  ['Inter font (OFL-1.1)', '@fontsource-variable/inter/LICENSE'],
  ['JetBrains Mono font (OFL-1.1)', '@fontsource-variable/jetbrains-mono/LICENSE'],
  ...FONTS.filter((f) => f.pkg).map((f) => [`${f.family} font (${JSON.parse(fs.readFileSync(nm(f.pkg + '/package.json'), 'utf8')).license})`, f.pkg + '/LICENSE']),
  ['node-llama-cpp (MIT) - runs local AI models with llama.cpp (MIT)', 'node-llama-cpp/LICENSE'],
  ['Electron (MIT)', 'electron/LICENSE'],
  ['MediaPipe Tasks Vision (Apache-2.0) - Smart Select detection and segmentation, with its models by Google LLC (Apache-2.0): the EfficientDet-Lite0 and EfficientDet-Lite2 object detectors and the interactive segmenter v2 ("Magic Touch"), put in vendor/models by tools/fetch-models.mjs', '@mediapipe/tasks-vision/LICENSE'],
  ['Transformers.js (Apache-2.0) - runs the on-device AI models (Segment Anything, portrait cut-out, Whisper captions). Copyright Hugging Face. Source: https://github.com/huggingface/transformers.js', 'file:tools/licenses/transformers-js-LICENSE.txt'],
  ['ONNX Runtime Web (MIT) - the engine Transformers.js runs models with, bundled in vendor/transformers. Source: https://github.com/microsoft/onnxruntime', 'file:tools/licenses/onnxruntime-LICENSE.txt'],
  ['SlimSAM-77 (Apache-2.0) - the Segment Anything model behind AI Select\'s Segment Anything engine, by Zigeng Chen et al., pruned from Segment Anything by Meta AI (Apache-2.0); ONNX conversion by Xenova (Hugging Face). Sources: https://github.com/czg1225/SlimSAM, https://huggingface.co/Xenova/slimsam-77-uniform', 'text:Licensed under the Apache License, Version 2.0. The full license text is in the Transformers.js section of this file.'],
  ['MODNet (Apache-2.0) - the portrait cut-out model behind AI Select\'s Portrait engine, by Zhanghan Ke et al.; ONNX conversion by Xenova (Hugging Face). Sources: https://github.com/ZHKKKe/MODNet, https://huggingface.co/Xenova/modnet', 'text:Licensed under the Apache License, Version 2.0. The full license text is in the Transformers.js section of this file.'],
  ['Whisper base (MIT) - the speech-to-text model behind on-device captions, by OpenAI; ONNX conversion by the ONNX Community (Hugging Face). Sources: https://github.com/openai/whisper, https://huggingface.co/onnx-community/whisper-base', 'file:tools/licenses/whisper-LICENSE.txt'],
  ['Mediabunny (MPL-2.0) - video file reading and writing for Video export. Source: https://github.com/Vanilagy/mediabunny', 'mediabunny/LICENSE'],
  ['PDF.js (Apache-2.0) - shows PDF pages, text and forms in Enterprise PDF. Source: https://github.com/mozilla/pdf.js', 'pdfjs-dist/LICENSE'],
  ['PDF.js character maps (Adobe, BSD-3-Clause)', 'pdfjs-dist/cmaps/LICENSE'],
  ['Foxit standard PDF fonts (BSD)', 'pdfjs-dist/standard_fonts/LICENSE_FOXIT'],
  ['Liberation fonts (OFL-1.1)', 'pdfjs-dist/standard_fonts/LICENSE_LIBERATION'],
  ['OpenJPEG image decoder (BSD-2-Clause)', 'pdfjs-dist/wasm/LICENSE_OPENJPEG'],
  ['PDF.js OpenJPEG build (Apache-2.0)', 'pdfjs-dist/wasm/LICENSE_PDFJS_OPENJPEG'],
  ['PDFium JBIG2 image decoder (BSD-3-Clause)', 'pdfjs-dist/wasm/LICENSE_JBIG2'],
  ['PDF.js JBIG2 build (Apache-2.0)', 'pdfjs-dist/wasm/LICENSE_PDFJS_JBIG2'],
  ['qcms color management (MIT)', 'pdfjs-dist/wasm/LICENSE_QCMS'],
  ['PDF.js qcms build (Apache-2.0)', 'pdfjs-dist/wasm/LICENSE_PDFJS_QCMS'],
  ['PDF.js color profile', 'pdfjs-dist/iccs/LICENSE'],
  ['@cantoo/pdf-lib (MIT) - saves changes into PDF files. Source: https://github.com/cantoo-scribe/pdf-lib', '@cantoo/pdf-lib/LICENSE.md'],
  ['fflate (MIT), bundled in @cantoo/pdf-lib and in the three.js FBX, EXR, 3MF, USDZ and KMZ loaders', 'fflate/LICENSE'],
  ['culori (MIT), bundled in @cantoo/pdf-lib', 'culori/LICENSE'],
  ['node-html-better-parser (MIT), bundled in @cantoo/pdf-lib', 'node-html-better-parser/LICENSE'],
  ['html-entities (MIT), bundled in @cantoo/pdf-lib', 'html-entities/LICENSE'],
  ['@pdf-lib/fontkit (MIT) - a fork of fontkit by Devon Govett. Source: https://github.com/Hopding/fontkit', 'text:MIT License\n\nCopyright (c) Devon Govett and the fontkit contributors\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.'],
  ['pako (MIT and Zlib), bundled in fontkit', 'pako/LICENSE'],
  ['Blockly (Apache-2.0) - block coding in Enterprise Code. Copyright 2011 Google LLC and Blockly contributors. Source: https://github.com/RaspberryPiFoundation/blockly', 'blockly/LICENSE'],
  ['Rapier (Apache-2.0) - physics in Enterprise Engine games. Copyright 2020 Dimforge EURL. Source: https://github.com/dimforge/rapier', '@dimforge/rapier3d-compat/LICENSE'],
  ['VexFlow (MIT) - sheet music and tablature in Enterprise Music. Source: https://github.com/0xfe/vexflow', 'vexflow/LICENSE'],
  ['Bravura music font (OFL-1.1) - the music symbols VexFlow draws, bundled in VexFlow. Source: https://github.com/steinbergmedia/bravura', 'file:tools/licenses/bravura-OFL.txt'],
].map(([title, p]) => `==== ${title} ====\n` + (p.startsWith('text:') ? p.slice(5) : p.startsWith('file:') ? fs.readFileSync(path.join(root, p.slice(5)), 'utf8') : fs.existsSync(nm(p)) ? fs.readFileSync(nm(p), 'utf8') : '(see package)') + '\n').join('\n');
fs.writeFileSync(out('LICENSES.txt'), lic);

for (const f of fs.readdirSync(out('.'), { recursive: true })) {
  const p = out(f); if (fs.statSync(p).isFile()) console.log(String(Math.round(fs.statSync(p).size / 1024)).padStart(6), 'KB ', f);
}
