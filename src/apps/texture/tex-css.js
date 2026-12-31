// Styles for Enterprise Texture. Panels follow the suite's light or dark look; the view keeps a calm dark backdrop
// in both, so colors on the model read the same.
export const CSS = `
.tex { display: flex; flex-direction: column; height: 100%; min-height: 0; position: relative; container-type: inline-size; container-name: tex; }

/* ---------- start screen ---------- */
.texs { flex: 1; overflow-y: auto; min-height: 0; }
.texs-in { max-width: 1120px; margin: 0 auto; padding: 32px 28px 64px; display: flex; flex-direction: column; gap: 16px; }
.texs-hero { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.texs-logo { width: 52px; height: 52px; border-radius: 14px; background: #c8763f; color: #fff; display: grid; place-items: center; flex: none; box-shadow: 0 6px 18px rgba(200, 118, 63, .3); }
.texs-hero h1 { font-size: 26px; font-weight: 700; margin: 0; letter-spacing: -.01em; }
.texs-hero p { margin: 2px 0 0; color: var(--text-2); max-width: 640px; }
.texs-hero .spacer { flex: 1; }
.texs-drop { border: 1.5px dashed var(--line-3); border-radius: 14px; padding: 22px; display: flex; align-items: center; gap: 16px; color: var(--text-2); background: var(--bg-2); }
.texs-drop.over { border-color: var(--accent); background: rgba(var(--accent-rgb), .08); }
.texs-drop b { color: var(--text); display: block; font-size: 15px; }
.texs-drop small { color: var(--text-3); }
.texs-sec { display: flex; flex-direction: column; gap: 10px; margin-top: 6px; }
.texs-sec h2 { font-size: 15px; font-weight: 600; margin: 0; color: var(--text-2); }
.texs-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; }
.texs-card { display: flex; flex-direction: column; text-align: left; padding: 0; background: var(--bg-2); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; color: var(--text); position: relative; transition: border-color .1s, transform .1s; }
.texs-card:hover { border-color: var(--line-3); transform: translateY(-1px); }
.texs-card:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.texs-thumb { aspect-ratio: 1; background: radial-gradient(circle at 50% 40%, #3b414c, #1c1f25); display: grid; place-items: center; color: #9aa3b2; overflow: hidden; }
.texs-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.texs-name { padding: 8px 10px 9px; font-size: 13px; font-weight: 600; display: flex; flex-direction: column; gap: 1px; }
.texs-name small { font-weight: 400; color: var(--text-3); font-size: 11.5px; }
.texs-del { position: absolute; top: 6px; right: 6px; opacity: 0; background: rgba(0, 0, 0, .55); color: #fff; border-radius: 8px; }
.texs-card:hover .texs-del, .texs-card:focus-within .texs-del { opacity: 1; }

/* ---------- editor ---------- */
.tex-work { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.tex-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); flex: none; overflow-x: auto; scrollbar-width: none; }
.tex-bar::-webkit-scrollbar { display: none; }
.tex-bar .spacer { flex: 1; min-width: 8px; }
.tex-bar > .select { flex: 0 1 210px; width: 210px; min-width: 120px; height: 30px; }
.tex-bar > .segmented, .tex-bar > .btn { flex: none; }
.tex-title { height: 30px; min-width: 110px; max-width: 220px; flex: 0 1 200px; background: transparent; border: 1px solid transparent; border-radius: 7px; padding: 0 8px; color: var(--text); font-weight: 600; font-size: 14px; }
.tex-title:hover { border-color: var(--line-2); } .tex-title:focus { border-color: var(--accent); outline: none; background: var(--bg-2); }
.tex-status { font-size: 12px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 260px; }
.tex-main { flex: 1; display: flex; min-height: 0; position: relative; }

.tex-tools { width: 46px; flex: none; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 0; background: var(--bg-1); border-right: 1px solid var(--line); overflow-y: auto; scrollbar-width: none; }
.tex-tools::-webkit-scrollbar { display: none; }
.tex-tool { width: 36px; height: 36px; border-radius: 9px; display: grid; place-items: center; color: var(--text-2); background: transparent; border: 0; position: relative; flex: none; }
.tex-tool:hover { background: var(--bg-3); color: var(--text); }
.tex-tool.active { background: rgba(var(--accent-rgb), .18); color: var(--accent); box-shadow: inset 0 0 0 1px rgba(var(--accent-rgb), .5); }
.tex-tool kbd { position: absolute; right: 2px; bottom: 1px; font-size: 8.5px; color: var(--text-3); font-family: inherit; }
.tex-tools hr { width: 26px; border: 0; border-top: 1px solid var(--line-2); margin: 5px 0; }
.tex-swatch { width: 28px; height: 28px; border-radius: 7px; border: 2px solid var(--bg-1); box-shadow: 0 0 0 1px var(--line-3); cursor: pointer; padding: 0; flex: none; margin-top: 4px; }

.tex-center { flex: 1; min-width: 0; display: flex; flex-direction: column; min-height: 0; }
.tex-viewwrap { flex: 1; position: relative; min-height: 0; background: #1b1e23; overflow: hidden; }
.tex-host { position: absolute; inset: 0; }
.tex-canvas { display: block; touch-action: none; outline: none; }
.tex-viewwrap.painting .tex-canvas { cursor: none; }
.tex-viewwrap.picking .tex-canvas, .tex-viewwrap.filling .tex-canvas { cursor: crosshair; }
.tex-cursor { position: absolute; display: none; pointer-events: none; border-radius: 50%; border: 1.5px solid rgba(255, 255, 255, .92); box-shadow: 0 0 0 1px rgba(0, 0, 0, .55), inset 0 0 0 1px rgba(0, 0, 0, .35); z-index: 3; }
.tex-cursor.erase { border-style: dashed; }
.tex-cursor.mask { border-color: #ffd166; }
.tex-divider { position: absolute; z-index: 2; cursor: col-resize; touch-action: none; }
.tex-divider::after { content: ''; position: absolute; left: 3px; top: 0; bottom: 0; width: 1px; background: #3a3f49; }
.tex-divider:hover::after { background: var(--accent); width: 2px; left: 2.5px; }
.tex-divider.vertical { cursor: row-resize; }
.tex-divider.vertical::after { left: 0; right: 0; top: 3px; bottom: auto; height: 1px; width: auto; }
.tex-divider.vertical:hover::after { height: 2px; top: 2.5px; width: auto; left: 0; }
.tex-hud { position: absolute; left: 10px; top: 10px; display: flex; gap: 6px; z-index: 2; pointer-events: none; flex-wrap: wrap; max-width: calc(100% - 20px); }
.tex-chip { pointer-events: auto; height: 26px; display: inline-flex; align-items: center; gap: 6px; padding: 0 9px; border-radius: 8px; background: rgba(20, 22, 27, .78); color: #e8ebf0; font-size: 12px; border: 1px solid rgba(255, 255, 255, .1); backdrop-filter: blur(6px); white-space: nowrap; }
button.tex-chip:hover { background: rgba(40, 44, 52, .9); }
.tex-chip.warn { color: #ffd38a; }
.tex-bake { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 2; display: none; align-items: center; gap: 10px; padding: 7px 12px; border-radius: 10px; background: rgba(20, 22, 27, .84); color: #dfe3ea; font-size: 12px; border: 1px solid rgba(255, 255, 255, .1); }
.tex-bake.on { display: flex; }
.tex-bake i { display: block; width: 120px; height: 4px; border-radius: 2px; background: rgba(255, 255, 255, .15); overflow: hidden; }
.tex-bake i b { display: block; height: 100%; background: var(--accent); width: 0; transition: width .2s; }
.tex-fail { position: absolute; inset: 0; display: none; place-items: center; text-align: center; color: #c9ced8; padding: 30px; z-index: 4; background: #1b1e23; }
.tex-fail.on { display: grid; }
.tex-help { position: absolute; right: 10px; bottom: 10px; z-index: 2; font-size: 11.5px; color: rgba(230, 234, 240, .62); text-align: right; pointer-events: none; line-height: 1.5; }
@container tex (max-width: 760px) { .tex-help { display: none; } }

/* ---------- shelf ---------- */
.tex-shelf { flex: none; height: 196px; border-top: 1px solid var(--line); background: var(--bg-1); display: flex; flex-direction: column; min-height: 0; }
.tex-shelf.off { display: none; }
.tex-shelf-top { display: flex; align-items: center; gap: 8px; padding: 4px 8px 0; flex: none; }
.tex-shelf-top .tabs { flex: 1; min-width: 0; overflow-x: auto; scrollbar-width: none; }
.tex-shelf-top .tab { flex: none; } /* keep each name whole: the row scrolls instead */
.tex-shelf-search { display: flex; align-items: center; gap: 6px; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 8px; padding: 0 8px; color: var(--text-3); width: 190px; flex: none; }
.tex-shelf-search input { flex: 1; height: 28px; background: transparent; border: 0; outline: none; color: var(--text); min-width: 0; font-size: 12.5px; }
.tex-shelf-body { flex: 1; overflow-y: auto; min-height: 0; padding: 8px 10px 10px; }
.tex-shelf-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
.tex-item { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px 4px 5px; border-radius: 10px; border: 1px solid transparent; background: transparent; color: var(--text-2); font-size: 11.5px; text-align: center; min-width: 0; cursor: grab; }
.tex-item:hover { background: var(--bg-3); border-color: var(--line-2); color: var(--text); }
.tex-item:focus-visible { outline: 2px solid var(--accent); }
.tex-item span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.25; }
.tex-ball { width: 58px; height: 58px; border-radius: 50%; flex: none; overflow: hidden; background: #2a2e36; display: grid; place-items: center; color: #c5cad3; box-shadow: 0 2px 6px rgba(0, 0, 0, .28); }
.tex-ball img { width: 100%; height: 100%; display: block; }
.tex-ball.square { border-radius: 12px; }
.tex-shelf-group { font-size: 11.5px; color: var(--text-3); font-weight: 600; text-transform: uppercase; letter-spacing: .04em; margin: 4px 2px 6px; grid-column: 1 / -1; }
.tex-shelf-none { color: var(--text-3); padding: 14px; font-size: 13px; }

/* ---------- side panel ---------- */
.tex-side { width: 318px; flex: none; border-left: 1px solid var(--line); background: var(--bg-1); display: flex; flex-direction: column; min-height: 0; }
.tex-side.off { display: none; }
@container tex (max-width: 1100px) { .tex-side { width: 290px; } }
.tex-side-scroll { flex: 1; overflow-y: auto; min-height: 0; }
.tex-side .section-body { padding: 4px 12px 12px; display: flex; flex-direction: column; gap: 9px; }
.tex-sets { display: flex; flex-direction: column; gap: 4px; }
.tex-set { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 8px; border: 1px solid transparent; background: transparent; color: var(--text-2); text-align: left; width: 100%; }
.tex-set:hover { background: var(--bg-3); }
.tex-set.active { background: rgba(var(--accent-rgb), .12); border-color: rgba(var(--accent-rgb), .45); color: var(--text); }
.tex-set b { font-weight: 600; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tex-set small { color: var(--text-3); font-size: 11px; }
.tex-set i { width: 8px; height: 8px; border-radius: 50%; background: #e0b341; flex: none; }
.tex-set i.done { background: #3fbf7f; }
.tex-note { font-size: 12px; color: var(--text-3); line-height: 1.45; }
.tex-note.warn { color: #e0a43a; }
.tex-row { display: flex; align-items: center; gap: 8px; }
.tex-row > label { font-size: 12.5px; color: var(--text-2); flex: 1; min-width: 0; }
.tex-row .select, .tex-row select { min-width: 0; flex: 0 1 160px; width: 160px; }
.tex-row > .segmented { flex: none; }
.tex-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }

.tex-layers { display: flex; flex-direction: column; gap: 2px; padding: 2px 0; }
.tex-layer { display: flex; align-items: center; gap: 6px; min-height: 40px; padding: 3px 6px 3px 4px; border-radius: 8px; border: 1px solid transparent; color: var(--text-2); cursor: pointer; position: relative; user-select: none; }
.tex-layer:hover { background: var(--bg-3); }
.tex-layer.active { background: rgba(var(--accent-rgb), .13); border-color: rgba(var(--accent-rgb), .5); color: var(--text); }
.tex-layer.masksel { border-color: #d9b44a; }
.tex-layer.off { opacity: .55; }
.tex-layer.drop-above::before, .tex-layer.drop-below::after { content: ''; position: absolute; left: 6px; right: 6px; height: 2px; background: var(--accent); border-radius: 1px; }
.tex-layer.drop-above::before { top: -2px; } .tex-layer.drop-below::after { bottom: -2px; }
.tex-layer.drop-in { box-shadow: inset 0 0 0 2px var(--accent); }
.tex-layer .eye { width: 26px; height: 26px; flex: none; display: grid; place-items: center; border-radius: 6px; color: var(--text-3); background: transparent; border: 0; padding: 0; }
.tex-layer .eye:hover { color: var(--text); background: var(--bg-2); }
.tex-layer .tw { width: 14px; flex: none; color: var(--text-3); background: none; border: 0; padding: 0; display: grid; place-items: center; }
.tex-lthumb { width: 30px; height: 30px; border-radius: 6px; flex: none; background: #2a2e36; display: grid; place-items: center; color: #c5cad3; overflow: hidden; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .06); }
.tex-lthumb.mask { background: #111; color: #ddd; border: 1px solid var(--line-2); cursor: pointer; }
.tex-lthumb.mask.on { box-shadow: 0 0 0 2px #d9b44a; }
.tex-lname { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.2; }
.tex-lname b { font-weight: 500; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: inherit; }
.tex-lname small { font-size: 11px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tex-lname input { height: 24px; font-size: 13px; padding: 0 5px; border: 1px solid var(--accent); border-radius: 5px; background: var(--bg-2); color: var(--text); outline: none; min-width: 0; }
.tex-layer .op { font-size: 11px; color: var(--text-3); flex: none; }
.tex-layer-acts { display: flex; gap: 2px; justify-content: flex-end; }
.tex-empty-layers { padding: 16px 8px; color: var(--text-3); font-size: 12.5px; text-align: center; line-height: 1.5; }

.tex-chans { display: flex; flex-wrap: wrap; gap: 4px; }
.tex-chan { height: 26px; padding: 0 9px; border-radius: 13px; border: 1px solid var(--line-2); background: transparent; color: var(--text-3); font-size: 12px; display: inline-flex; align-items: center; gap: 5px; }
.tex-chan.on { background: rgba(var(--accent-rgb), .14); border-color: rgba(var(--accent-rgb), .55); color: var(--text); }
.tex-gen { border: 1px solid var(--line-2); border-radius: 10px; padding: 8px 10px 10px; display: flex; flex-direction: column; gap: 8px; background: var(--bg-2); }
.tex-gen-head { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--text); }
.tex-gen-head .spacer { flex: 1; }
.tex-gen.off { opacity: .6; }
.tex-pick { display: flex; align-items: center; gap: 8px; }
.tex-pick .sw { width: 30px; height: 26px; border-radius: 6px; border: 1px solid var(--line-3); padding: 0; flex: none; cursor: pointer; }
.tex-pick label { flex: 1; font-size: 12.5px; color: var(--text-2); }
.tex-ids { display: flex; flex-wrap: wrap; gap: 4px; }
.tex-ids span { font-size: 11.5px; padding: 1px 7px; border-radius: 9px; background: var(--bg-3); color: var(--text-2); }
.tex-matcard { display: flex; align-items: center; gap: 10px; padding: 6px; border-radius: 10px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); text-align: left; width: 100%; }
.tex-matcard:hover { border-color: var(--line-3); }
.tex-matcard .tex-ball { width: 42px; height: 42px; }
.tex-matcard b { display: block; font-size: 13px; } .tex-matcard small { color: var(--text-3); font-size: 11.5px; }

/* ---------- phones and narrow windows ---------- */
@container tex (max-width: 700px) {
  .tex-tools { width: 42px; } .tex-tool { width: 34px; height: 34px; }
  .tex-shelf { height: 168px; } .tex-shelf-search { width: 130px; }
  .tex-shelf.drawer-open .tex-shelf-search, .tex-shelf.as-drawer .tex-shelf-search { width: 108px; }
  .tex-status { display: none; }
  .tex-bar { gap: 4px; padding: 6px 8px; }
  .tex-bar .tex-lbl > span { display: none; } .tex-bar .tex-lbl { padding: 0 8px; }
  .tex-bar > .select { flex: 0 1 132px; width: 132px; min-width: 96px; }
  .tex-title { min-width: 64px; flex: 1 1 90px; }
}
/* a phone on its side: the help would cover the little height the view has */
.is-short .tex-help { display: none; }
/* phones: undo and redo are in the app bar, and the shelf and the layers panel slide in from its buttons */
.is-phone .tex-bar .tex-wide, .is-short .tex-bar .tex-wide { display: none; }
.tex-side.drawer-open, .tex-shelf.drawer-open { display: flex; }
`;
