// Enterprise Assist: an offline natural-language helper that needs no AI model.
// It understands requests like "make it brighter", "add a title that says Hello" or
// "how do I remove a green screen" by matching them to app commands and built-in help.

const SYN = {
  brighter: 'brightness up increase', lighter: 'brightness up', darker: 'brightness down decrease', dim: 'brightness down',
  warmer: 'temperature warm', cooler: 'temperature cool', colder: 'temperature cool', saturated: 'saturation', vivid: 'saturation vibrance',
  bw: 'black white grayscale', greyscale: 'grayscale black white', monochrome: 'grayscale', sepia: 'vintage sepia',
  cut: 'split cut razor', chop: 'split', trim: 'trim', remove: 'delete remove', erase: 'delete erase', del: 'delete',
  bg: 'background', backdrop: 'background', greenscreen: 'chroma key green screen', 'green-screen': 'chroma key green screen',
  text: 'text title', caption: 'captions subtitles', subtitle: 'captions subtitles', words: 'text',
  slide: 'slide', deck: 'slides presentation', doc: 'document', sheet: 'spreadsheet', cell: 'cell',
  sum: 'sum total add', total: 'sum total', average: 'average mean', avg: 'average', chart: 'chart graph', graph: 'chart graph',
  bigger: 'larger increase zoom', smaller: 'decrease zoom out', undo: 'undo', redo: 'redo', save: 'save', export: 'export save download',
  person: 'subject person select', people: 'subject person', subject: 'subject', sky: 'sky', blur: 'blur', sharpen: 'sharpen',
  run: 'run execute', play: 'play', stop: 'stop pause', new: 'new add create', make: 'create', add: 'add insert new', insert: 'insert add',
  crop: 'crop', rotate: 'rotate', flip: 'flip mirror', resize: 'resize scale', enhance: 'enhance auto improve', fix: 'fix auto enhance',
  cube: 'box cube', ball: 'sphere ball', light: 'light lamp', game: 'game engine play',
};
const STOP = new Set(['the', 'a', 'an', 'my', 'this', 'that', 'it', 'to', 'please', 'can', 'you', 'i', 'want', 'would', 'like', 'of', 'in', 'on', 'for', 'and', 'me', 'some', 'bit', 'little', 'more', 'lot', 'just', 'be', 'is', 'with', 'how', 'do', 'should', 'could']);
const stem = (w) => w.replace(/(ing|ed|es|s|er)$/, '') || w;

export function tokens(text) {
  const words = text.toLowerCase().replace(/["“”].*?["“”]/g, ' ').replace(/[^a-z0-9%\s-]/g, ' ').split(/\s+/).filter(Boolean);
  const out = new Set();
  for (const w of words) {
    if (STOP.has(w)) continue;
    out.add(stem(w)); if (SYN[w]) for (const s of SYN[w].split(' ')) out.add(stem(s));
  }
  return out;
}

/** Pull arguments out of a request: quoted text, "titled X", numbers, percentages. */
export function extractArgs(text) {
  const args = {};
  const q = text.match(/["“]([^"”]+)["”]/); if (q) args.text = q[1];
  if (!args.text) { const m = text.match(/\b(?:called|titled|named|saying|says|that says|with the text|text)\s+(.+)$/i); if (m) args.text = m[1].trim(); }
  const n = text.match(/(-?\d+(?:\.\d+)?)\s*(%|percent|px|seconds?|secs?|s\b)?/i); if (n) { args.number = parseFloat(n[1]); args.unit = (n[2] || '').toLowerCase(); }
  if (/\b(down|less|decrease|darker|lower|reduce|cooler)\b/i.test(text)) args.direction = -1;
  else if (/\b(up|more|increase|brighter|raise|warmer|boost)\b/i.test(text)) args.direction = 1;
  return args;
}

function scoreCommand(qTokens, cmd) {
  const text = (cmd.title + ' ' + (cmd.keywords || []).join(' ') + ' ' + (cmd.nl || []).join(' ')).toLowerCase();
  const ct = new Set(text.replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean).map(stem));
  let hit = 0; for (const t of qTokens) if (ct.has(t)) hit++;
  if (!hit) return 0;
  return hit / Math.sqrt(qTokens.size) + hit / Math.sqrt(ct.size) * 0.5;
}

/** Best command matches for a natural-language request. */
export function interpret(query, commandList, app) {
  const qt = tokens(query); if (!qt.size) return [];
  const args = extractArgs(query);
  return commandList.filter((c) => !c.hidden && c.category !== 'Apps')
    .map((c) => ({ c, s: scoreCommand(qt, c) + (c.app && c.app === app ? 0.25 : 0) }))
    .filter((x) => x.s > 0.55).sort((a, b) => b.s - a.s).slice(0, 3)
    .map(({ c, s }) => ({ title: c.title + (args.text && c.takesText ? ` “${args.text}”` : ''), icon: c.icon || 'wand-sparkles', hint: 'Do it', score: s, run: () => c.run(args), cmd: c, args }));
}

/* ---------- Built-in help (works with no AI model) ---------- */
export const HELP = [
  { k: 'ai select person people animal dog cat horse subject object video photo effects right click choose preview blue outline track', a: 'Pick the **AI Select** tool (the person icon with a sparkle) in Enterprise Photo or Effects. With **Enterprise Smart Select** (the default; a one-time 38 MB download, then it works offline), point at a person, animal or object: it turns **blue** to show exactly what a click would select, with its name next to the pointer. Click to select it (the selection gets a moving dashed outline), or drag a box around something. In Photo, Shift adds and Alt removes (the preview turns red), and the **People** and **Animals** buttons select everyone at once. In Effects, clicking tracks the subject through the whole clip, forward and backward from the frame you are on. Right-click the tool to choose another AI: Enterprise Subject (instant), Enterprise Precise, Segment Anything or a cloud vision model.' },
  { k: 'green screen chroma key background remove video effects', a: 'Open **Enterprise Effects**, select the clip and click **Green screen** in the toolbar: it finds the screen color and removes it (it is the **Chroma key** effect in the Keying group). Adjust Tolerance, Edge softness and Spill removal until the edges look clean, and put a background on the track below. Is green light reflected on the person being removed too? Right-click them → **Exclude from green screen**.' },
  { k: 'invert selection select inverse everything else reverse selection opposite rest except', a: 'Press **Ctrl+Shift+I** (or Edit → **Invert selection**, or right-click) in any app that selects things. **Photo**: the selected pixels flip, so you get everything except what you picked. **Effects**: with a subject picked by AI Select, everything except the subject becomes the selection (so Remove background removes the person instead, Color pop keeps the background in color); with masks, the masks flip. **Video**: every other clip gets selected. **3D** and **Engine**: every other object (Shift or Ctrl+click picks several; they move, copy and delete together). **Presents**: every other element on the slide. **Spreadsheets**: every other cell with data (Ctrl+click adds ranges). **Music**: every other note in the open melody. **Code**: all the other text, as several selections. Writings keeps one continuous text selection, so it has no invert.' },
  { k: 'green screen exclude protect person keep reflection spill green shirt hole transparent subject removed by mistake', a: 'In **Enterprise Effects**, right-click the person in the preview and choose **Exclude from green screen** (or in AI Select, right-click the person while they are blue → **Select this and exclude it from green screen**). If nobody is picked yet, it asks you to click them, tracks them through the clip, and from then on nothing on them is removed, even green light reflected on their skin or clothes. In the Chroma key effect, **Keyed edge on the subject** sets how far in from their outline the green screen still works (for clean edges), and **Still remove the green tint on the subject** takes the green cast off them while keeping them whole. Choose it again to turn it off.' },
  { k: 'remove background photo cutout transparent', a: 'In **Enterprise Photo**, choose Image → **Remove Background**. It finds the main subject on this computer and makes the rest transparent. Refine with the Brush on the layer mask, then export as PNG to keep transparency.' },
  { k: 'edit frame video photo single frame', a: 'In **Enterprise Video**, move the playhead to the frame, then choose **Send to → Edit this frame in Photo**. Edit it in Enterprise Photo, then click **Apply to Video** in the banner to put the edited frame back as a freeze frame or overlay.' },
  { k: 'cut split clip trim video timeline', a: 'In **Enterprise Video**, put the playhead where you want to cut and press **S** (or click the scissors). Drag the edges of a clip to trim. Delete removes the selected clip; Shift+Delete closes the gap (ripple delete).' },
  { k: 'graph editor keyframe curve ease easing bezier handle speed smooth overshoot bounce elastic animation curve', a: 'In **Enterprise Effects**, select an animated clip and click **Graph** in the toolbar (or Layer → Graph editor). Every animated value is a curve: drag keyframes to change when they happen (hold Shift to move only in time or only in value, Alt to skip frame snapping), drag a box to select several, then click an ease at the top (**Smooth**, **Ease in**, **Ease out**, **Overshoot**, **Anticipate**, **Bounce**, **Elastic**, **Hold**). Select one keyframe to see its **handles** and pull them for your own curve. Click a value name on the left to see only it with its numbers; **Keyframes** shows one row per value instead. Double-click a curve to add a keyframe, press Delete to remove the selected ones, and use the mouse wheel to zoom (Shift+wheel to scroll).' },
  { k: 'shape layer rectangle ellipse circle star polygon heart arrow line draw shape motion graphics pen path', a: 'In **Enterprise Effects**, click **Shapes** in the toolbar and pick one (rectangle, ellipse, polygon, star, line, arrow or heart), then drag on the preview to draw it where you want it, at that size (hold Shift for an even one). Or pick **Draw with the pen**: click to add corners, drag to make a curve, click the first point to close the shape, and Enter to finish an open line. In the Inspector you set the size, roundness, fill (a color or a gradient), outline, dashes, and animate any of them with the diamond buttons. Double-click a point of a pen shape to switch it between sharp and smooth.' },
  { k: 'draw on trim path write on stroke reveal animate outline signature handwriting', a: 'Select a shape in **Enterprise Effects** and open **Draw on (trim paths)** in the Inspector. **Draw on** makes it draw itself in, **Draw off** erases it, **On and off** does one and then the other; or set Start, End and Offset yourself and keyframe them. Turn on **Outline** (and turn Fill off) for the look of a pen drawing the shape.' },
  { k: 'mask feather soft edge invert vignette shape mask hide part show only area cut out ellipse rectangle', a: 'In **Enterprise Effects**, select a clip, click **Mask** and pick an ellipse or a rectangle, then drag over the part you want to show (or choose **Draw a mask with the pen** for any shape). In the Inspector\'s **Masks** section: **Feather** softens the edge, **Expansion** grows or shrinks it, **Invert** shows everything outside instead, and the mode (add, subtract, intersect, difference) sets how several masks combine. Drag a mask\'s points on the preview to reshape it; turn on the diamond next to Shape to animate it, and it morphs between your keyframes.' },
  { k: 'motion blur shutter angle fast moving smear speed realistic', a: 'Select the clip in **Enterprise Effects** and turn on **Motion blur** in the Inspector\'s Motion section (or Layer → Motion blur). Anything that moves (position, size or turning, from keyframes, wiggle or an animation preset) then blurs along its movement like a real camera. **Shutter angle** sets how long the blur is: 180° looks like film, higher is stronger. Layers that stand still cost nothing.' },
  { k: 'wiggle shake handheld camera shake random movement float nervous jitter', a: 'In **Enterprise Effects**, select a clip and turn on **Wiggle** in the Inspector\'s Motion section, or pick one from Layer → Wiggle: **Handheld camera**, **Shake**, **Float** or **Nervous**. Speed, Move, Turn and Zoom set how much it wanders, and each can be keyframed (to calm a shake down, for example). **New random pattern** gives a different path. It repeats exactly every time you play, so it exports as you see it.' },
  { k: 'animate preset one click animation pop in fade slide zoom spin drop bounce pulse ken burns entrance exit', a: 'Select a clip in **Enterprise Effects** and click **Animate**: **Come in** (fade, slide, pop, zoom, spin, drop, elastic), **Go out** (fade, slide, zoom, spin) or **Keep moving** (pulse, spin, Ken Burns, float, shake, handheld). It adds normal keyframes with nice easing, so you can change them afterwards in the Graph editor.' },
  { k: 'text animation letter by letter typewriter word by word animate letters title reveal kinetic typography', a: 'Select a text clip in **Enterprise Effects** (or Video) and choose a style under **Animate letters** in the Inspector: fade, rise, drop, pop, spin, blur, come together, decode, wave or jitter. Pick whether it goes one letter, word or line at a time, how long each one takes, the delay between them, the order (forward, backward, from the center or random), and whether it also animates out at the end.' },
  { k: 'blend mode blending screen multiply overlay soft light add color dodge burn difference luminosity', a: 'Select a clip and open **Blend mode** in the Inspector (or Layer → Blend mode in Effects). There are 23: Normal; darken modes (Darken, Multiply, Color burn, Linear burn); lighten modes (Lighten, Screen, Color dodge, Add); contrast modes (Overlay, Soft light, Hard light, Vivid light, Linear light, Pin light); Difference, Exclusion, Subtract and Divide; and Hue, Saturation, Color and Luminosity. **Screen** or **Add** is the usual choice for light leaks, fire and glows on black.' },
  { k: 'ripple roll slip slide blade trim tool edit timeline gap shorten clip', a: 'Enterprise Video has the trim tools editors use, on the strip left of the timeline (or press the key): **Select (V)** moves and trims; **Ripple (B)** trims a clip and moves everything after it so no gap is left; **Roll (N)** moves the cut between two clips (one gets longer, the other shorter); **Slip (Y)** changes which part of the video plays without moving the clip; **Slide (U)** moves a clip between its neighbors, which grow and shrink to fit; **Blade (C)** cuts where you click. With the playhead over a clip, **Q** cuts from its start to the playhead and **W** from the playhead to its end, closing the gap.' },
  { k: 'in out point range mark loop export part section lift', a: 'Press **I** to set the In point and **O** for the Out point at the playhead (or right-click the time ruler). Shift+I and Shift+O jump to them, X clears them. Turn on loop to play just that part, export only that part (Range: In to out), or right-click the ruler and choose **Remove In to Out and close gap**.' },
  { k: 'color wheels lift gamma gain offset grade shadows highlights warm cool teal orange curves lut cube look', a: 'Select a video clip in **Enterprise Video** or Effects and open **Pro color** in the Inspector. Drag a color wheel to tint the shadows (Lift), midtones (Gamma), highlights (Gain) or everything (Offset); the slider under each wheel makes that range darker or brighter. Shift drags finely; double-click resets. Below are Curves, a Color mixer for eight colors, and **LUT**: load a .cube file (from a camera maker or a look pack) and set its strength. Tip: warm highlights with cool shadows is the classic film look.' },
  { k: 'scopes waveform parade vectorscope histogram exposure skin tone broadcast levels', a: 'Click the **scopes** button (the pulse line) under the preview in Enterprise Video or Effects. **Waveform** shows brightness from black (0) to white (100) across the picture; **Parade** shows red, green and blue side by side, which should line up in grey areas; **Vector** shows hue and saturation, with skin tones near the dashed line; **Histogram** counts pixels per brightness and warns about clipped black or white.' },
  { k: 'audio mixer volume track fader pan mute solo meter loud quiet balance music voice', a: 'Open the **Mixer** tab on the left of Enterprise Video: each track has a fader (volume), pan (left or right), **M** (mute) and **S** (solo: hear only that track), with level meters while playing. The Master strip sets the overall volume, and **Limit** keeps it from distorting. To change one clip, drag the yellow volume line on the clip in the timeline; double-click the line to add a point so the volume can rise or fall over time.' },
  { k: 'loudness lufs normalize youtube podcast tv spotify too quiet too loud even out', a: 'In the Video **Mixer** tab, click **Measure** under Loudness to see how loud the whole video sounds in LUFS (the unit YouTube, Spotify and TV use), then click a target: **-14 LUFS** for online video, **-16** for podcasts or **-23** for TV. To make clips match each other, select them and click **Even out loudness** in the Inspector, or click **Normalize loudness** on one clip.' },
  { k: 'export faster than real time frame exact mp4 webm wav m4a sound only render', a: 'Click **Export** in Enterprise Video. Choose MP4 or WebM (or Sound only as WAV), a size up to 4K, frame rate and quality, and the whole timeline or just In to Out. Every frame is rendered exactly and it is usually faster than real time; the progress shows the speed and time left.' },
  { k: 'detach audio separate sound from video unlink', a: 'Right-click a video clip in **Enterprise Video** and choose **Detach audio**. Its sound becomes its own clip on an audio track (so you can move, trim or mix it separately) and the video clip is muted.' },
  { k: 'title text add video caption', a: 'In **Enterprise Video**, click **Text** in the toolbar to add a title at the playhead. Pick a style preset, then edit the words, font, color and animation in the Inspector.' },
  { k: 'captions subtitles auto transcribe speech', a: 'In **Enterprise Video**, select a clip with speech and choose **AI → Auto captions**. Whisper can run on this computer (one-time download) or through your OpenAI/Groq key. You can edit every caption afterwards.' },
  { k: 'color grade lut look preset cinematic video', a: 'Select a clip in **Enterprise Video** and open the **Color** tab. Start from a preset (Cinematic, Vintage, Noir…) and fine-tune Exposure, Contrast, Temperature and Saturation. Click AI Match to auto-balance the shot.' },
  { k: 'export video render mp4 webm', a: 'In **Enterprise Video**, choose **File → Export video**. Pick a preset (YouTube 1080p, Vertical 9:16, Square…) and Enterprise renders your timeline to a video file.' },
  { k: 'layers photo blend mode opacity', a: 'Enterprise Photo has layers like other pro editors. Use the Layers panel to add, reorder, hide, change opacity and blend modes. Adjustments apply to the selected layer.' },
  { k: 'presets photo filter look', a: 'In **Enterprise Photo**, open the **Presets** panel and click a look. Each preset is a set of adjustments you can still tweak in the Adjust panel.' },
  { k: 'erase object content aware heal remove spot', a: 'Use the **Heal** brush in Enterprise Photo to paint over an object or blemish. Enterprise fills it in from the surrounding image on this computer. For larger areas, select it and use **Generative Fill** if you added an image AI.' },
  { k: 'code run language python javascript c rust go java', a: 'In **Enterprise Code**, write code in any language and press **Run** (Ctrl+Enter). Web projects and JavaScript run instantly; other languages run with the compilers installed on your computer (Enterprise tells you if one is missing).' },
  { k: 'ai coding agent build app code', a: 'Open the AI panel in **Enterprise Code** and describe what you want. The AI can read and write project files and run code. With “Suggest, I approve” on, you see each change as a diff and choose Apply.' },
  { k: 'game engine make game visual scripting nodes', a: 'Open **Enterprise Engine** and pick a template. Select an object, then add behavior with the **Script** tab (JavaScript) or the **Visual Script** tab (drag nodes like On Key Pressed → Move). Press **Play** to test.' },
  { k: 'multiplayer online lan game friends', a: 'In **Enterprise Engine**, open Game Settings and turn on **Multiplayer**. Press Play, then share the room name. Friends on your network join through your computer; for internet play, set a relay address in Settings → Multiplayer.' },
  { k: 'server host website start server', a: 'Open **Enterprise Server** to host a Code project as a website, run a Node or Python server with live logs, or open multiplayer rooms. It shows the address other devices on your network can use.' },
  { k: '3d model cube sphere material render', a: 'In **Enterprise 3D**, add shapes from the toolbar, move them with the gizmo (W move, E rotate, R scale), and set materials in the Inspector. Use **Render** to make a high-quality image you can send to Photo.' },
  { k: 'spreadsheet formula sum average chart', a: 'In **Enterprise Spreadsheets**, type = to start a formula, like =SUM(A1:A10). Select data and click **Chart** to make a bar, line or pie chart. Ask AI to write a formula from a description.' },
  { k: 'design poster flyer social post instagram story logo card invitation thumbnail youtube graphic template canva banner certificate', a: 'Open **Enterprise Design**. Pick a size (Instagram post, story, YouTube thumbnail, A4 or Letter poster, logo, card…) or start from one of the 20 templates. Add text, shapes, lines, photo frames and 2,000+ icons from the panels on the left, then change colors, fonts and effects on the right. **Download** saves PNG, JPG, SVG or a print-ready PDF.' },
  { k: 'design resize magic resize story post size change format another size', a: 'In **Enterprise Design**, click **Resize** in the toolbar (or the size next to the name). Pick a new size and choose **Make a resized copy** (keeps the original) or **Resize this design**. Everything is scaled and moved to fit; backgrounds and bands stretch edge to edge.' },
  { k: 'design text readable contrast hard to read accessibility check color fix', a: 'In **Enterprise Design**, choose **AI → Check that text is easy to read**. It compares each text with what is behind it on this computer and lists anything that is hard to read; **Fix** makes the text just light or dark enough. It never changes anything until you click.' },
  { k: 'design photo frame drop photo crop mask circle shape picture fill', a: 'In **Enterprise Design**, add a **Photo frame** from Elements (circle, rounded, star, heart, blob…), then drop a photo on it: the photo fills the shape. Double-click the photo (or **Crop** on the right) to move and zoom it inside the frame.' },
  { k: 'design brand kit colors fonts palette recolor theme logo colors', a: 'In **Enterprise Design**, open **Colors**. Click a color under **Colors in this design** to change it everywhere, try **Palette ideas** or a ready-made palette to recolor the whole design (text stays readable), pick colors from a photo, and save your **Brand kit** (colors plus heading and text fonts).' },
  { k: 'slides presentation present theme', a: 'In **Enterprise Presents**, add slides from the left panel, pick a theme, and press **Present** for full-screen mode with presenter notes. You can turn a Writings document into slides with Send to → Presents.' },
  { k: 'document write ai rewrite improve grammar', a: 'In **Enterprise Writings**, select text and right-click → **AI** to improve, shorten, expand, fix grammar or change tone. The offline Proofread checks spelling and style with no model at all.' },
  { k: 'local ai model download offline free no limits llama', a: 'Open **Settings → AI models & keys** and download a model under **Enterprise Local AI**. It runs on your computer with llama.cpp: private, free and unlimited, and works offline after the download. Qwen2.5 Coder 7B is recommended for coding.' },
  { k: 'api key openai anthropic claude gemini bring your own', a: 'Open **Settings → AI models & keys**, choose a provider (Anthropic, OpenAI, Gemini, Mistral, Groq, OpenRouter…) and paste your key. Keys are stored only on this computer and sent only to that provider.' },
  { k: 'audio music song beat record instrument piano guitar chords melody autotune tune vocal pitch midi', a: 'Open **Enterprise Music** to record from a microphone, play 22 built-in instruments (piano, guitars, strings, synths, bells…) in the piano roll, add chords from the song key, make beats with five drum kits, and tune vocals with **Autotune**. **Song starter** sets up chords, bass and drums for you to build on. Send the mix to Enterprise Video as a music or voice track.' },
  { k: 'send to switch app carry over handoff', a: 'Every app shares one project. Use **Send to** in the top bar to carry work into another app, for example a video frame into Photo, a document into Presents, or a chart into Writings. Switching apps never loses your place.' },
  { k: 'shortcut keyboard command palette search', a: 'Press **Ctrl+K** (⌘K on Mac) to search every command, or just type what you want, like “make it brighter”. Ctrl+J opens the AI assistant.' },
  { k: 'project save export backup', a: 'Enterprise saves automatically. Use the project menu (top right) to rename, create, open, export a portable **.enterprise** file, or import one.' },
];

export function helpAnswer(query) {
  const qt = tokens(query); if (!qt.size) return null;
  let best = null, bestScore = 0;
  for (const e of HELP) {
    const et = new Set(e.k.split(' ').map(stem)); let s = 0; for (const t of qt) if (et.has(t)) s++;
    const score = s / Math.sqrt(qt.size);
    if (score > bestScore) { bestScore = score; best = e; }
  }
  return bestScore >= 0.6 ? best.a : null;
}

export function registerAssist(commands) {
  commands.addResolver((q, app) => {
    const res = interpret(q, commands.available(), app);
    const help = /^(how|what|where|why|can i|is there)\b/i.test(q) ? helpAnswer(q) : null;
    if (help) res.unshift({ title: 'How to: ' + q, icon: 'circle-help', hint: 'Help', run: () => import('../core/shell.js').then(({ shell }) => shell.send('ai', { kind: 'help', text: q, answer: help })) });
    return res;
  });
}
