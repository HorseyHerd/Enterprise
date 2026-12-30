// Packs the game runtime, three.js and a scene into ONE self-contained HTML page.
// The same page powers the Play window (inside a locked-down sandboxed frame) and exported games,
// which run anywhere: double-click the file, put it on a website, or host it with Enterprise Server.
import { blobToDataURL } from '../../core/dom.js';

const MODULES = ['csg', 'mesh', 'rig', 'uv', 'curves', 'kelvin', 'character', 'anim', 'fx', 'clips', 'sprites', 'tiles', 'build', 'physics', 'pathfind', 'gfx', 'systems', 'gamepad', 'input', 'controls', 'menu', 'runtime']; // dependency order
const here = (f) => new URL(f, import.meta.url).href;
const vendor = (f) => new URL('../../../vendor/three/' + f, import.meta.url).href;
const textCache = new Map();
const getText = (url) => { if (!textCache.has(url)) textCache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error('Missing file: ' + url); return r.text(); })); return textCache.get(url); };

/** The runtime as one classic script. three.js comes from the global __T (vendor/three/three-game.js). */
export async function runtimeScript() {
  const addons = new Set(); let out = '';
  for (const id of MODULES) {
    let src = await getText(here(id + '.js')); const exports = [];
    src = src.replace(/^import \* as THREE from 'three';[ \t]*$/m, '');
    src = src.replace(/^import \{([^}]+)\} from 'three\/addons';[ \t]*$/m, (m, names) => { names.split(',').map((x) => x.trim()).filter(Boolean).forEach((n) => addons.add(n)); return ''; });
    src = src.replace(/^import \{([^}]+)\} from '\.\/([\w-]+)\.js';[ \t]*$/gm, (m, names, mod) => `const {${names.replace(/\s+as\s+/g, ': ')}} = __m_${mod};`); // import { a as b } → const { a: b }
    src = src.replace(/^import \* as (\w+) from '\.\/([\w-]+)\.js';[ \t]*$/gm, (m, name, mod) => `const ${name} = __m_${mod};`); // import * as M → the whole module
    if (/^import /m.test(src)) throw new Error(`Unexpected import left in ${id}.js`);
    src = src.replace(/^export (async function|function|class|const|let) (\w+)/gm, (m, kw, name) => { exports.push(name); return `${kw} ${name}`; });
    if (/^export /m.test(src)) throw new Error(`Unexpected export left in ${id}.js`); // only `export function/class/const/let name` can be bundled
    out += `const __m_${id} = (() => {\n${src}\nreturn { ${exports.join(', ')} };\n})();\n`;
  }
  return `(function () {\n"use strict";\nconst THREE = window.__T;\nconst { ${[...addons].join(', ')} } = window.__T;\n${out}window.__ENTERPRISE_GAME = __m_runtime;\n})();\n`;
}


/** Asset ids a scene needs (textures, models) plus every sound in the project (scripts refer to sounds by name). */
export function usedAssets(scene, allAssets) {
  const ids = new Set();
  if (scene.settings?.env === 'hdri' && scene.settings.hdri?.asset) ids.add(scene.settings.hdri.asset); // the lighting picture
  for (const o of scene.objects) { if (o.material?.map) ids.add(o.material.map); for (const v of Object.values(o.material?.maps || {})) if (v) ids.add(v); if (o.model?.assetId) ids.add(o.model.assetId); for (const x of o.clips?.extra || []) if (x.assetId) ids.add(x.assetId); for (const img of [o.sprite?.image, o.tilemap?.image]) if (img && !String(img).startsWith('builtin:')) ids.add(img); }
  for (const a of allAssets) if (a.type === 'audio' && !a.internal) ids.add(a.id);
  return [...ids];
}

const PAGE_CSS = 'html,body{margin:0;height:100%;overflow:hidden;background:#000;color:#fff;font-family:Inter,system-ui,sans-serif}#game{position:fixed;inset:0}';
const safe = (code) => code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

/** A complete game in one HTML page. bridge: talk to Enterprise (Play window) through postMessage. */
export async function gameHTML(scene, { assets = [], getBlob, title, bridge = false, save = null, prefs = null, levels = null, scenes = null, titleScreen = null } = {}) {
  // A game with levels carries every scene it can go to (each once), the order of its levels and its title screen.
  const docs = [scene, ...(levels || []), ...(scenes || [])].filter((d, i, a) => d?.objects && a.findIndex((x) => x?.id === d.id) === i);
  // HDR skies and soft (area) lights need extra three.js parts: carried only by games that use them.
  const extras = docs.some((d) => d.objects.some((o) => o.light?.kind === 'area') || (d.settings?.env === 'hdri' && ['hdr', 'exr'].includes(d.settings.hdri?.kind)));
  const [three, rapier, runtime, extra] = await Promise.all([getText(vendor('three-game.js')), getText(new URL('../../../vendor/rapier/rapier-game.js', import.meta.url).href), runtimeScript(), extras ? getText(vendor('render-extras-game.js')) : '']);
  const map = {};
  for (const id of new Set(docs.flatMap((d) => usedAssets(d, assets)))) { const a = assets.find((x) => x.id === id); const blob = await getBlob(id); if (blob) map[id] = { url: await blobToDataURL(blob), name: a?.name || id }; }
  const data = { scene, assets: map, bridge };
  if (docs.length > 1) data.scenes = docs.slice(1);
  if (levels?.length > 1) data.levelIds = levels.map((d) => d.id);
  if (titleScreen?.on) data.title = { on: true, text: String(titleScreen.text || '').slice(0, 120), subtitle: String(titleScreen.subtitle || '').slice(0, 200) };
  if (bridge && save) data.save = save; // saved progress while testing inside Enterprise
  if (bridge && prefs) data.prefs = prefs; // the tester's own control and graphics settings
  if (docs.some((d) => d.objects.some((o) => o.geometry?.kind === 'text'))) data.fontURL = 'data:application/json;base64,' + utf8b64(await getText(vendor('helvetiker_bold.typeface.json')));
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title || (titleScreen?.on && titleScreen.text) || scene.name)}</title>
<!-- Made with Enterprise Engine. three.js is MIT licensed (https://threejs.org). Rapier physics is Apache-2.0 licensed (https://rapier.rs). -->
<style>${PAGE_CSS}</style></head>
<body><div id="game"></div>
<script>${safe(three)}</script>
${extra ? `<script>${safe(extra)}</script>\n` : ''}<script>${safe(rapier)}</script>
<script>window.__GAME__ = ${json};</script>
<script>${safe(runtime)}</script>
<script>window.__ENTERPRISE_GAME.boot();</script>
</body></html>`;
}

function utf8b64(s) { const bytes = new TextEncoder().encode(s); let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(bin); }
const esc = (s) => String(s || 'Game').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
