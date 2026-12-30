// Builds src/core/icon-data.js: the Lucide icons Enterprise uses (ISC license, https://lucide.dev).
// To add an icon, put its Lucide name in the list below and run `npm run icons` (needs `npm install`).
// tools/vendor.mjs runs this too.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ICONS = `scale align-horizontal-space-around align-vertical-space-around align-horizontal-distribute-center align-vertical-distribute-center vector-square lasso-select pen ruler-dimension-line paint-roller square-dashed-bottom-code rotate-cw-square eye-closed scan-line pipette tablet rectangle-horizontal text-cursor-input space arrow-big-right move-up-right group ungroup frame locate square-dashed-mouse-pointer copy-plus bring-to-front send-to-back align-start-vertical align-center-vertical align-end-vertical align-start-horizontal align-center-horizontal align-end-horizontal move-right arrow-left-right columns-3 rows-3 face-slightly-smiling
house sparkles message-square clapperboard image wand-sparkles code gamepad-2 feather presentation sheet box server audio-waveform palette folder terminal
plus minus x check chevron-down chevron-up chevron-left chevron-right ellipsis ellipsis-vertical search settings sun moon undo-2 redo-2 save download upload share-2 copy clipboard clipboard-paste scissors trash-2 eye eye-off lock lock-open
play pause square skip-back skip-forward rewind fast-forward repeat volume-2 volume-x mic mic-off camera film music music-2 type bold italic underline strikethrough align-left align-center align-right align-justify list list-ordered list-checks quote link heading-1 heading-2 heading-3 image-plus table table-2
zoom-in zoom-out maximize minimize maximize-2 minimize-2 move mouse-pointer-2 hand crop brush eraser paint-bucket pipette lasso wand square-dashed circle-dashed stamp bandage pen-tool shapes triangle circle star hexagon arrow-right arrow-left arrow-up arrow-down layers sliders-horizontal sun-medium contrast droplet thermometer aperture sparkle user users globe wifi plug cpu key-round bot brain send refresh-cw rotate-cw rotate-ccw flip-horizontal-2 flip-vertical-2 grid-3x3 ruler magnet split
file file-text file-plus folder-open folder-plus file-code file-image file-video file-audio history info circle-help circle-alert triangle-alert circle-check loader-circle external-link log-out monitor smartphone laptop cloud cloud-off hard-drive database chart-column chart-line chart-pie calculator sigma square-function filter arrow-up-down text-cursor keyboard command cylinder cone pyramid lightbulb video layout-template layout-grid columns-2 rows-2 panel-left panel-right panel-bottom zap flame snowflake cloud-rain rocket trophy coins heart bookmark tag bell calendar clock timer gauge activity waves audio-lines captions scan scan-face focus crosshair target compass mountain trees car drum piano guitar keyboard-music
grip-vertical grip-horizontal pencil pen-line highlighter paintbrush spray-can blend layers-2 square-stack images film list-video spline route workflow git-branch boxes package component puzzle bug play-circle stop-circle pause-circle circle-play circle-stop
indent-increase indent-decrease remove-formatting baseline whole-word replace subscript superscript wrap-text text
corner-down-left corner-up-right move-horizontal move-vertical scaling expand shrink locate-fixed scan-line crop square-split-horizontal
dices shuffle wand-2 sparkles circle-dot dot cuboid torus slice merge combine unfold-horizontal
pipette rainbow sunrise sunset cloud-sun moon-star sun-moon
mail at-sign hash dollar-sign percent euro
monitor-play tv radio podcast headphones speaker
gamepad joystick swords shield sword crown ghost skull
app-window app-window-mac panels-top-left layout-dashboard kanban notebook-pen book-open library
list-tree network share link-2 unlink power power-off plug-zap cable
wand-sparkles scan-text languages spell-check file-search text-search
arrow-big-up arrow-big-down
pill gem diamond flag tree-pine braces variable mouse-pointer-click squares-unite squares-subtract squares-intersect rotate-3d move-3d scale-3d orbit blocks git-merge wind cookie flashlight toggle-left square-play footprints heart-pulse rabbit bolt land-plot circle-user brick-wall fence sprout cloudy satellite sailboat plane ship tent castle
trash eighth-notes eighth-note text-align-start text-align-center text-align-end text-align-justify-start file-music rotate-ccw-clock circle-question-mark circle-exclamation-point triangle-exclamation-point list-filter waves-horizontal circle-pause list-indent-increase list-indent-decrease text-wrap link-horizontal link-off mirror-rectangular
droplets pointer hand-grab sun-dim eclipse file-down file-up image-down image-up blinds chart-area circle-slash layers-plus file-input file-output
step-back step-forward scan-eye arrow-down-to-line arrow-right-to-line vibrate circle-off plane-takeoff arrow-right-from-line move-up circle-plus slash arrow-up-from-line arrow-left-to-line separator-vertical chevrons-left-right scissors-line-dashed sliders-vertical brackets chart-column-big volume-1 circle-gauge chart-scatter swatch-book
scan-search stethoscope corner-down-right message-square-text git-fork git-commit-horizontal grid-2x2 folder-tree align-vertical-justify-start align-vertical-justify-center align-vertical-justify-end
squircle pentagon
calendar-days calendar-range calendar-check calendar-plus calendar-clock calendar-x chart-gantt list-todo list-plus list-filter user-plus circle-user-round tags milestone square-check-big square-check archive funnel
briefcase graduation-cap party-popper megaphone alarm-clock hourglass paperclip chevrons-up-down chevrons-left chevrons-right layout-list shopping-cart dumbbell heart-pulse square-kanban
arrow-down-wide-narrow flag-triangle-right cake ticket utensils hammer code-xml newspaper sprout piggy-bank store calendar-sync
user-round armchair arrow-down-right person-arms-spread person-walking person-running person-sitting person-ellipse baby building
venetian-mask
file-box file-braces file-axis-3d file-stack package-open scroll-text square-terminal folder-input file-play file-terminal square-code book-open-text circle-stop
`.split(/\s+/).filter(Boolean);
const iconDir = path.join(root, 'node_modules', 'lucide/dist/esm/icons');
const data = {}; const missing = [];
for (const name of [...new Set(ICONS)]) {
  const file = path.join(iconDir, name + '.mjs');
  if (!fs.existsSync(file)) { missing.push(name); continue; }
  const mod = await import(pathToFileURL(file).href);
  // Convert [[tag, attrs], ...] to a compact SVG inner string.
  data[name] = mod.default.map(([tag, attrs]) => '<' + tag + Object.entries(attrs).map(([k, v]) => ` ${k}="${v}"`).join('') + '/>').join('');
}
fs.writeFileSync(path.join(root, 'src/core/icon-data.js'),
  '// Generated by tools/icons.mjs from Lucide icons (ISC license, https://lucide.dev). Do not edit by hand.\nexport default ' + JSON.stringify(data) + ';\n');
console.log(`Wrote ${Object.keys(data).length} icons.` + (missing.length ? ' Not found (skipped, some have custom glyphs or aliases in src/core/icons.js): ' + missing.join(', ') : ''));

// Enterprise Design's icon library: every Lucide icon (loaded only when Design needs it).
// Lucide ships some icons under several names (old names kept as aliases). Each drawing is stored once, under
// its simplest name ("clock", not "clock-4"); the other names go in ALIASES so searching for them still works.
const byInner = new Map();
for (const f of fs.readdirSync(iconDir).filter((x) => x.endsWith('.mjs') && x !== 'index.mjs').sort()) {
  const mod = await import(pathToFileURL(path.join(iconDir, f)).href); if (!Array.isArray(mod.default)) continue;
  const inner = mod.default.map(([tag, attrs]) => '<' + tag + Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => ` ${k}="${v}"`).join('') + '/>').join('');
  const names = byInner.get(inner) || []; names.push(f.replace(/\.mjs$/, '')); byInner.set(inner, names);
}
const lib = {}, aliases = {};
const simplest = (names) => [...names].sort((a, b) => (/\d/.test(a) - /\d/.test(b)) || a.split('-').length - b.split('-').length || a.length - b.length || a.localeCompare(b))[0];
for (const [inner, names] of byInner) { const keep = simplest(names); lib[keep] = inner; for (const n of names) if (n !== keep) aliases[n] = keep; }
const sorted = Object.fromEntries(Object.entries(lib).sort(([a], [b]) => a.localeCompare(b)));
fs.mkdirSync(path.join(root, 'src/apps/design'), { recursive: true });
fs.writeFileSync(path.join(root, 'src/apps/design/icon-library.js'),
  '// Generated by tools/icons.mjs from Lucide icons (ISC license, https://lucide.dev). Do not edit by hand.\nexport const ALIASES = ' + JSON.stringify(aliases) + ';\nexport default ' + JSON.stringify(sorted) + ';\n');
console.log(`Wrote ${Object.keys(sorted).length} icons (and ${Object.keys(aliases).length} other names) for Design.`);
