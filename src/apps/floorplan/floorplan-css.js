// Styles for Enterprise Floor Plan. The app's panels follow the suite's light or dark look; the plan itself is
// drawn on light paper like a printed plan, so walls, floors and furniture read the same in both.
export const CSS = `
.fp { display: flex; flex-direction: column; height: 100%; min-height: 0; position: relative; }

/* ---------- Start screen ---------- */
.fps { flex: 1; overflow-y: auto; min-height: 0; }
.fps-in { max-width: 1120px; margin: 0 auto; padding: 36px 32px 64px; display: flex; flex-direction: column; gap: 16px; }
.fps-hero { display: flex; align-items: center; gap: 16px; }
.fps-logo { width: 52px; height: 52px; border-radius: 14px; background: #0ea5a4; color: #fff; display: grid; place-items: center; flex: none; box-shadow: 0 6px 18px rgba(14, 165, 164, .28); }
.fps-hero h1 { font-size: 26px; font-weight: 700; margin: 0; letter-spacing: -.01em; }
.fps-hero p { margin: 2px 0 0; color: var(--text-2); }
.fps-ask { display: flex; align-items: center; gap: 10px; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 12px; padding: 7px 7px 7px 14px; color: var(--text-3); transition: border-color .12s, box-shadow .12s; }
.fps-ask:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(var(--accent-rgb), .18); }
.fps-ask-in { flex: 1; background: transparent; border: 0; outline: none; font-size: 15px; height: 36px; color: var(--text); min-width: 0; }
.fps-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: -4px; }
.fps-chip { height: 26px; padding: 0 11px; border-radius: 13px; border: 1px solid var(--line-2); background: transparent; color: var(--text-2); font-size: 12.5px; }
.fps-chip:hover { border-color: var(--accent); color: var(--text); }
.fps-hint { font-size: 12px; color: var(--text-3); padding-left: 4px; margin-top: -6px; }
.fps-sec { display: flex; flex-direction: column; gap: 10px; margin-top: 8px; }
.fps-sech { display: flex; align-items: center; gap: 8px; min-height: 28px; }
.fps-sech h2 { font-size: 15px; font-weight: 600; margin: 0; color: var(--text-2); }
@media (max-width: 760px) { .fps-sech { flex-wrap: wrap; row-gap: 6px; } .fps-sech h2 { flex: 1 0 100%; } }
.fps-units { margin-left: 8px; }
.fps-docs, .fps-tpls { display: grid; grid-template-columns: repeat(auto-fill, minmax(206px, 1fr)); gap: 12px; }
.fps-doc, .fps-tpl { display: flex; flex-direction: column; text-align: left; padding: 0; background: var(--bg-2); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; transition: border-color .1s, transform .1s; color: var(--text); }
.fps-doc:hover, .fps-tpl:hover { border-color: var(--line-3); transform: translateY(-1px); }
.fps-thumb { height: 136px; background: #f4f5f6; display: grid; place-items: center; overflow: hidden; border-bottom: 1px solid var(--line); }
.fps-thumb img { width: 100%; height: 100%; object-fit: contain; padding: 10px; box-sizing: border-box; display: block; }
.fpw-opt { flex: none; gap: 6px; }
.fps-blank { color: #9aa1ad; display: grid; place-items: center; width: 56px; height: 56px; border: 2px dashed #c9ced8; border-radius: 12px; }
.fps-meta { padding: 9px 12px 11px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.fps-meta b { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fps-meta .dim { font-size: 12px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.35; }

/* ---------- Workspace ---------- */
.fpw { flex: 1; display: flex; flex-direction: column; min-height: 0; container: fpw / inline-size; }
.fpw-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); flex: none; overflow-x: auto; scrollbar-width: none; }
.fpw-bar::-webkit-scrollbar { display: none; }
.fpw-title { background: transparent; border: 1px solid transparent; color: var(--text); font-weight: 600; font-size: 13.5px; padding: 4px 8px; border-radius: 6px; flex: 0 1 200px; width: 200px; min-width: 80px; text-overflow: ellipsis; }
.fpw-title:hover { border-color: var(--line-2); }
.fpw-title:focus { border-color: var(--accent); background: var(--bg-2); outline: none; }
.fpw-tools { flex: none; margin: 0 2px; }
.fpw-zoom { min-width: 58px; justify-content: center; font-variant-numeric: tabular-nums; }
.fpw-mode { flex: none; }
@container fpw (max-width: 1180px) { .fpw-lbl > span { display: none; } .fpw-lbl { padding: 0 8px; } }
@container fpw (max-width: 1040px) { .fpw-bar { gap: 4px; padding: 6px 8px; } .fpw-zoom { min-width: 50px; } }
@container fpw (max-width: 800px) { .fpw-title { flex-basis: 110px; } }
.fpw-main { flex: 1; display: flex; min-height: 0; position: relative; }
.fpw-left { width: 236px; flex: none; border-right: 1px solid var(--line); background: var(--bg-1); display: flex; flex-direction: column; min-height: 0; }
.fpw-right { width: 272px; flex: none; border-left: 1px solid var(--line); background: var(--bg-1); overflow-y: auto; min-height: 0; }
.fpw-left.off, .fpw-right.off { display: none; }
@container fpw (max-width: 1000px) { .fpw-right { width: 240px; } .fpw-left { width: 204px; } }
.fpw-center { flex: 1; min-width: 0; position: relative; display: flex; }
.fpw-center > .fpe, .fpw-center > .fp3 { flex: 1; }
.fpw-levels { display: flex; align-items: center; gap: 4px; height: 34px; padding: 0 8px; border-top: 1px solid var(--line); background: var(--bg-1); flex: none; overflow-x: auto; scrollbar-width: none; }
.fpw-levels::-webkit-scrollbar { display: none; }
.fpw-level { height: 24px; padding: 0 12px; border-radius: 6px; border: 1px solid transparent; background: transparent; color: var(--text-2); font-size: 12.5px; white-space: nowrap; flex: none; display: inline-flex; align-items: center; gap: 6px; }
.fpw-level:hover { background: var(--bg-3); color: var(--text); }
.fpw-level.on { background: var(--bg-3); border-color: var(--line-2); color: var(--text); font-weight: 600; }
.fpw-stat { font-size: 12px; color: var(--text-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.fpw-sug { position: absolute; left: 50%; bottom: 48px; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 14px; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 12px; box-shadow: 0 10px 30px rgba(0, 0, 0, .25); z-index: 5; font-size: 13px; max-width: calc(100% - 32px); }
.fpw-sug b { white-space: nowrap; }
.fpw-sug .dim { color: var(--text-3); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fpw-check { position: absolute; right: 12px; top: 12px; width: min(400px, calc(100% - 24px)); max-height: 60%; display: flex; flex-direction: column; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 12px; box-shadow: 0 10px 30px rgba(0, 0, 0, .25); z-index: 5; overflow: hidden; }
.fpw-check-h { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 12px; border-bottom: 1px solid var(--line); font-size: 13px; }
.fpw-check-list { overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 2px; }
.fpw-issue { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 7px; font-size: 12.5px; line-height: 1.35; text-align: left; background: none; border: 0; color: var(--text); width: 100%; }
.fpw-issue:hover { background: var(--bg-3); }
.fpw-issue > svg { flex: none; color: var(--warn, #f59e0b); }
.fpw-issue.tip > svg { color: var(--accent); }
.fpw-issue.ok > svg { color: #22c55e; }

/* ---------- Plan canvas ---------- */
.fpe { flex: 1; position: relative; overflow: hidden; outline: none; touch-action: none; user-select: none; -webkit-user-select: none; background: #eceef1;
  --fp-sel: #2f6bff; --fp-sel-rgb: 47, 107, 255; --fp-ink: #1d2025; --fp-ink-2: #4a515e; --fp-wall: #3a3f47; --fp-wall-ext: #23272d; --fp-floor: #fbfbf9; --fp-guide: #e0457b; }
:root[data-theme="light"] .fpe { background: #f1f2f4; }
.fpe > svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.fpe svg * { pointer-events: none; }
.fpe svg text { font-family: Inter, system-ui, sans-serif; }
.fpe svg path, .fpe svg polygon, .fpe svg rect, .fpe svg circle, .fpe svg ellipse, .fpe svg line { vector-effect: non-scaling-stroke; }
.fpe-tip { position: absolute; left: 12px; bottom: 10px; max-width: calc(100% - 24px); padding: 4px 10px; border-radius: 7px; background: rgba(255, 255, 255, .92); color: #3d434d; font-size: 12px; pointer-events: none; box-shadow: 0 1px 3px rgba(0, 0, 0, .12); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fpe-tip:empty { display: none; }
.fpe-tip-warn { background: #fff7e6; color: #8a5300; }
.fpe-typed { position: absolute; right: 12px; bottom: 10px; padding: 4px 10px; border-radius: 7px; background: #1d2025; color: #fff; font-size: 12.5px; font-variant-numeric: tabular-nums; pointer-events: none; }
.fpe-hint { position: absolute; left: 50%; top: 12px; transform: translateX(-50%); padding: 6px 12px; border-radius: 8px; background: rgba(29, 32, 37, .88); color: #fff; font-size: 12.5px; pointer-events: none; white-space: nowrap; }
.fpe-inline { position: absolute; z-index: 4; height: 30px; padding: 0 8px; border-radius: 6px; border: 1.5px solid var(--fp-sel); background: #fff; color: #15171b; font: 600 14px Inter, system-ui, sans-serif; text-align: center; outline: none; box-shadow: 0 4px 14px rgba(0, 0, 0, .18); }
.fpe-empty { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; }
.fpe-empty > div { display: flex; flex-direction: column; align-items: center; gap: 6px; color: #6b7280; font-size: 13px; text-align: center; max-width: 340px; line-height: 1.45; }
.fpe-empty b { color: #2b2f36; font-size: 15px; }

/* the drawing */
.fp-g1 { stroke: rgba(30, 40, 60, .055); stroke-width: 1; }
.fp-g2 { stroke: rgba(30, 40, 60, .11); stroke-width: 1; }
.fp-trace { opacity: .45; }
.fp-below polygon { fill: none; stroke: rgba(29, 32, 37, .22); stroke-width: 1; stroke-dasharray: 5 4; }
.fp-floor { fill: var(--fp-floor); stroke: none; }
.fp-floor.fp-hov { filter: brightness(.97); }
.fp-floor-pat { stroke: none; }
.fp-pl { fill: none; stroke: rgba(60, 50, 40, .16); stroke-width: .7; }
.fp-wo { fill: var(--fp-ink); stroke: var(--fp-ink); stroke-width: 2.2; stroke-linejoin: round; }
.fp-wf { fill: var(--fp-wall); stroke: none; }
.fp-wf.fp-ext { fill: var(--fp-wall-ext); }
.fp-wf.fp-hov { fill: #59606b; }
.fp-wf.fp-on { fill: #3b5fc4; }
.fp-jamb { stroke: var(--fp-ink); stroke-width: 1.3; fill: none; }
.fp-leaf { stroke: var(--fp-ink); stroke-width: 1.8; fill: none; }
.fp-swing { stroke: var(--fp-ink-2); stroke-width: .9; fill: none; stroke-dasharray: 3 2.5; }
.fp-slide { fill: #fff; stroke: var(--fp-ink); stroke-width: 1; }
.fp-win { fill: #fff; stroke: var(--fp-ink); stroke-width: 1.1; }
.fp-glass { stroke: #4b88b8; stroke-width: 1; fill: none; }
.fp-gap { fill: none; stroke: var(--fp-ink-2); stroke-width: .9; stroke-dasharray: 4 3; }
.fp-op.fp-hov .fp-leaf, .fp-op.fp-hov .fp-win, .fp-op.fp-hov .fp-jamb { stroke: #59606b; }
.fp-op.fp-on .fp-leaf, .fp-op.fp-on .fp-win, .fp-op.fp-on .fp-jamb, .fp-op.fp-on .fp-slide, .fp-op.fp-on .fp-swing, .fp-op.fp-on .fp-gap { stroke: var(--fp-sel); }
.fp-op.fp-ghost { opacity: .75; }
.fp-op.fp-ghost .fp-win, .fp-op.fp-ghost .fp-slide { fill: rgba(var(--fp-sel-rgb), .12); }
.fp-op.fp-ghost * { stroke: var(--fp-sel); }
.fp-op.fp-ghost.fp-bad * { stroke: #e5484d; }
/* furniture: tinted by each piece's own colour (--c) */
.fp-it .fp-o { fill: color-mix(in srgb, var(--c, #c8c2b8) 16%, #ffffff); stroke: color-mix(in srgb, var(--c, #c8c2b8) 30%, #2b2f36); stroke-width: 1; }
.fp-it .fp-s { fill: color-mix(in srgb, var(--c, #c8c2b8) 34%, #ffffff); stroke: color-mix(in srgb, var(--c, #c8c2b8) 30%, #2b2f36); stroke-width: .8; }
.fp-it .fp-t { fill: color-mix(in srgb, var(--c, #c8c2b8) 24%, #ffffff); stroke: color-mix(in srgb, var(--c, #c8c2b8) 25%, #4a515e); stroke-width: .6; }
.fp-it .fp-f { fill: color-mix(in srgb, var(--c, #c8c2b8) 35%, #2b2f36); stroke: none; }
.fp-it .fp-l { fill: none; stroke: color-mix(in srgb, var(--c, #c8c2b8) 25%, #3d434d); stroke-width: .7; }
.fp-it .fp-d { fill: none; stroke: #3d434d; stroke-width: .8; stroke-dasharray: 4 3; }
.fp-it .fp-rd { fill: none; stroke: #6b7280; stroke-width: .6; stroke-dasharray: 3 3; }
.fp-it .fp-g { fill: #dcebd3; stroke: #3d6b3a; stroke-width: .8; }
.fp-it .fp-w { fill: #d6edf6; stroke: #3d6b85; stroke-width: .8; }
.fp-it .fp-a { fill: none; stroke: #3d434d; stroke-width: .9; }
.fp-it .fp-rg { fill: color-mix(in srgb, var(--c, #c8c2b8) 45%, #ffffff); stroke: color-mix(in srgb, var(--c, #c8c2b8) 40%, #4a515e); stroke-width: .6; }
.fp-it.fp-low { opacity: .92; }
.fp-up .fp-o, .fp-up .fp-s, .fp-up .fp-t, .fp-up .fp-rg { fill: rgba(255, 255, 255, .25); stroke: #4a515e; stroke-dasharray: 4 3; }
.fp-it.fp-hov .fp-o { stroke: #59606b; stroke-width: 1.4; }
.fp-it.fp-on .fp-o { stroke: var(--fp-sel); stroke-width: 1.4; }
/* measurements and words */
.fp-dim { fill: none; stroke: #6b7280; stroke-width: .8; }
.fp-dim.fp-user { stroke: #2d3138; stroke-width: 1; }
.fp-dim.fp-user.fp-on { stroke: var(--fp-sel); }
.fp-dim.fp-live { stroke: var(--fp-sel); stroke-width: 1.2; }
.fp-dimt { fill: #4a515e; font-weight: 500; text-anchor: middle; dominant-baseline: central; paint-order: stroke; stroke: rgba(255, 255, 255, .9); stroke-width: 3px; stroke-linejoin: round; font-variant-numeric: tabular-nums; }
.fp-usert { fill: #15171b; font-weight: 600; }
.fp-rname { fill: #15171b; font-weight: 650; text-anchor: middle; paint-order: stroke; stroke: rgba(255, 255, 255, .85); stroke-width: 3px; stroke-linejoin: round; }
.fp-unnamed { fill: #8b929e; font-weight: 500; font-style: italic; }
.fp-rarea { fill: #4a515e; text-anchor: middle; paint-order: stroke; stroke: rgba(255, 255, 255, .85); stroke-width: 3px; stroke-linejoin: round; font-variant-numeric: tabular-nums; }
.fp-label { fill: #15171b; font-weight: 500; text-anchor: middle; dominant-baseline: central; paint-order: stroke; stroke: rgba(255, 255, 255, .85); stroke-width: 3px; stroke-linejoin: round; }
.fp-issue { fill: #f59e0b; stroke: #fff; stroke-width: 1.5; }
.fp-issue-x { stroke: #fff; stroke-width: 2; stroke-linecap: round; fill: none; }
/* on top: selection, handles, drafts, guides */
.fp-hovbox { fill: none; stroke: rgba(var(--fp-sel-rgb), .55); stroke-width: 1.5; }
.fp-hovroom { fill: rgba(var(--fp-sel-rgb), .05); stroke: rgba(var(--fp-sel-rgb), .45); stroke-width: 1.5; }
.fp-selbox { fill: none; stroke: var(--fp-sel); stroke-width: 1.5; }
.fp-selwall { fill: rgba(var(--fp-sel-rgb), .28); stroke: var(--fp-sel); stroke-width: 1.5; }
.fp-selroom { fill: rgba(var(--fp-sel-rgb), .07); stroke: var(--fp-sel); stroke-width: 2; stroke-dasharray: 7 4; fill-rule: evenodd; }
.fp-handle { fill: #fff; stroke: var(--fp-sel); stroke-width: 1.5; }
.fp-handle.fp-edge { fill: var(--fp-sel); stroke: #fff; }
.fp-handle.fp-rot { fill: #fff; }
.fp-handle.fp-node { fill: #fff; stroke-width: 2; }
.fp-draft { fill: rgba(var(--fp-sel-rgb), .35); stroke: var(--fp-sel); stroke-width: 1.2; }
.fp-draftroom { fill: rgba(var(--fp-sel-rgb), .08); stroke: var(--fp-sel); stroke-width: 1.5; stroke-dasharray: 6 4; }
.fp-dot { fill: var(--fp-sel); }
.fp-marquee { fill: rgba(var(--fp-sel-rgb), .07); stroke: var(--fp-sel); stroke-width: 1; stroke-dasharray: 4 3; }
.fp-guide { stroke: var(--fp-guide); stroke-width: 1; stroke-dasharray: 5 4; fill: none; }
.fp-snap { fill: none; stroke: var(--fp-guide); stroke-width: 1.6; }
.fp-ghost { opacity: .6; }
.fp-ghost.fp-sug { opacity: .55; }
.fp-ghost .fp-o, .fp-ghost .fp-s { fill: color-mix(in srgb, var(--c, #c8c2b8) 25%, #ffffff); stroke: var(--fp-sel); stroke-width: 1.2; }
.fp-ghost.fp-sug .fp-o { stroke-dasharray: 5 3; }
.fp-ghost .fp-t, .fp-ghost .fp-l, .fp-ghost .fp-rg, .fp-ghost .fp-g, .fp-ghost .fp-w, .fp-ghost .fp-a { stroke: var(--fp-sel); }
.fp-tag { fill: #fff; font-size: 11.5px; font-weight: 600; text-anchor: middle; dominant-baseline: central; paint-order: stroke; stroke: rgba(29, 32, 37, .86); stroke-width: 7px; stroke-linejoin: round; font-variant-numeric: tabular-nums; }
.fp-tag-strong { stroke: var(--fp-sel); }

/* ---------- 3D view ---------- */
.fp3 { flex: 1; position: relative; overflow: hidden; background: #dfe7ee; }
.fp3-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; outline: none; touch-action: none; }
.fp3-bar { position: absolute; left: 12px; top: 12px; display: flex; align-items: center; gap: 4px; padding: 4px; border-radius: 10px; background: var(--bg-1); border: 1px solid var(--line-2); box-shadow: 0 4px 16px rgba(0, 0, 0, .18); z-index: 2; }
.fp3-bar .btn.active, .fp3-bar .btn.active:not(.btn-ghost):not(.btn-subtle) { background: rgba(var(--accent-rgb), .18); color: var(--text); }
.fp3-sep { width: 1px; height: 20px; background: var(--line-2); margin: 0 2px; }
.fp3-hint { position: absolute; left: 12px; bottom: 10px; padding: 4px 10px; border-radius: 7px; background: rgba(255, 255, 255, .9); color: #3d434d; font-size: 12px; pointer-events: none; }
.fp3-lock { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(10, 14, 20, .35); cursor: pointer; z-index: 1; }
.fp3-lock > div { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 18px 24px; border-radius: 14px; background: rgba(17, 20, 26, .88); color: #fff; text-align: center; max-width: 320px; line-height: 1.45; }
.fp3-lock b { font-size: 16px; }
.fp3-lock span { font-size: 12.5px; color: #c9ced8; }

/* ---------- Library (left) ---------- */
.fpl { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.fpl-head { display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 9px; margin: 10px 10px 6px; border-radius: 7px; background: var(--bg-3); border: 1px solid var(--line); color: var(--text-3); flex: none; }
.fpl-head:focus-within { border-color: var(--accent); }
.fpl-q { flex: 1; border: 0; background: none; outline: none; height: 28px; font-size: 12.5px; color: var(--text); min-width: 0; }
.fpl-list { flex: 1; overflow-y: auto; padding: 0 8px 16px; min-height: 0; }
.fpl-sec { margin-bottom: 2px; }
.fpl-cat { display: flex; align-items: center; gap: 6px; width: 100%; height: 30px; padding: 0 6px; background: none; border: 0; border-radius: 6px; color: var(--text-2); font-size: 12.5px; font-weight: 600; text-align: left; }
.fpl-cat:hover { color: var(--text); background: var(--bg-3); }
.fpl-cat > span:not(.fpl-n) { flex: 1; }
.fpl-n { font-size: 11px; color: var(--text-3); font-weight: 500; font-variant-numeric: tabular-nums; }
.fpl-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(68px, 1fr)); gap: 4px; padding: 2px 0 8px; }
.fpl-tile { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 6px 3px 5px; background: transparent; border: 1px solid transparent; border-radius: 8px; color: var(--text-2); font-size: 11px; line-height: 1.2; cursor: grab; text-align: center; min-width: 0; }
.fpl-tile:hover { background: var(--bg-3); border-color: var(--line-2); color: var(--text); }
.fpl-tile.on { border-color: var(--accent); background: rgba(var(--accent-rgb), .12); color: var(--text); }
.fpl-tile:active { cursor: grabbing; }
.fpl-tile > span { overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; max-width: 100%; }
.fpl-tile img, .fp-thumb { width: 44px; height: 44px; display: block; border-radius: 6px; background: #f6f6f4; pointer-events: none; }
.fpl-none { padding: 14px 6px; color: var(--text-3); font-size: 12.5px; }

/* ---------- Properties (right) ---------- */
.fpp { padding: 4px 0 24px; font-size: 12.5px; }
.fpp-itemhead { display: flex; align-items: center; gap: 10px; padding: 10px 12px 4px; min-height: 44px; }
.fpp-itemhead b { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fpp-itemhead > svg { color: var(--text-3); flex: none; }
.fpp-sec { padding: 8px 12px; display: flex; flex-direction: column; gap: 8px; }
.fpp-sec + .fpp-sec { border-top: 1px solid var(--line); }
.fpp-h { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--text-3); }
.fpp-row { display: flex; align-items: center; gap: 8px; min-height: 28px; flex-wrap: wrap; }
.fpp-l { width: 72px; flex: none; color: var(--text-2); }
.fpp-row > .fpp-in, .fpp-row > .fpp-inwrap, .fpp-row > .select, .fpp-row > .fpp-btns, .fpp-row > .segmented { flex: 1; min-width: 0; }
.fpp-hint { flex-basis: 100%; padding-left: 80px; color: var(--text-3); font-size: 11.5px; line-height: 1.35; margin-top: -4px; }
.fpp-in { width: 100%; height: 28px; border-radius: 6px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); padding: 0 8px; font-size: 12.5px; outline: none; min-width: 0; font-variant-numeric: tabular-nums; }
.fpp-in:focus { border-color: var(--accent); }
.fpp-in.bad { border-color: #e5484d; box-shadow: 0 0 0 2px rgba(229, 72, 77, .2); }
.fpp-len { max-width: 110px; }
.fpp-deg { max-width: 76px; min-width: 0; }
.fpp-inwrap { display: flex; min-width: 0; }
.fpp-note { color: var(--text-3); font-size: 12px; line-height: 1.45; }
.fpp-btns { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.fpp-chip { height: 24px; padding: 0 10px; border-radius: 12px; border: 1px dashed var(--line-3); background: transparent; color: var(--text-2); font-size: 12px; }
.fpp-chip:hover { border-color: var(--accent); color: var(--text); }
.fpp-total { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.fpp-total b { font-size: 20px; font-weight: 700; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }
.fpp-total span { color: var(--text-3); font-size: 12px; }
.fpp-rooms { display: flex; flex-direction: column; gap: 1px; }
.fpp-room { display: flex; align-items: center; justify-content: space-between; gap: 8px; height: 28px; padding: 0 8px; border-radius: 6px; border: 0; background: none; color: var(--text); font-size: 12.5px; text-align: left; }
.fpp-room:hover { background: var(--bg-3); }
.fpp-room .dim { color: var(--text-3); font-variant-numeric: tabular-nums; }
.fpp-floors { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.fpp-floor { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 4px 2px 5px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg-2); color: var(--text-2); font-size: 10.5px; }
.fpp-floor:hover { border-color: var(--line-3); color: var(--text); }
.fpp-floor.on { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); color: var(--text); }
.fpp-fsw { width: 100%; height: 22px; border-radius: 5px; border: 1px solid rgba(0, 0, 0, .1); display: block; }
.fpp-sw { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.fpp-swb { width: 22px; height: 22px; border-radius: 50%; border: 1px solid rgba(0, 0, 0, .14); padding: 0; flex: none; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .25); }
.fpp-swb:hover { transform: scale(1.12); }
.fpp-swb.on { box-shadow: 0 0 0 2px var(--bg-1), 0 0 0 4px var(--accent); }
.fpp-kinds { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
.fpp-kind { display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 8px; border-radius: 7px; border: 1px solid var(--line); background: var(--bg-2); color: var(--text-2); font-size: 12px; text-align: left; overflow: hidden; }
.fpp-kind > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fpp-kind:hover { border-color: var(--line-3); color: var(--text); }
.fpp-kind.on { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); color: var(--text); }

/* ---------- Dialogs ---------- */
.fpd-in { width: 100%; min-height: 76px; resize: vertical; border-radius: 8px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); padding: 8px 10px; font: inherit; font-size: 13.5px; outline: none; line-height: 1.45; }
.fpd-in:focus { border-color: var(--accent); }
.fpd-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 8px; }
.fpd-note { color: var(--text-3); font-size: 12px; line-height: 1.45; margin-top: 6px; }
`;
