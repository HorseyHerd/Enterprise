// Styles for Enterprise Diagrams. The app chrome follows the suite's light or dark look; the page itself follows
// the diagram's theme.
export const CSS = `
.dg { display: flex; flex-direction: column; height: 100%; min-height: 0; position: relative; }

/* ---------- Start screen ---------- */
.dgs { flex: 1; overflow-y: auto; min-height: 0; }
.dgs-in { max-width: 1120px; margin: 0 auto; padding: 36px 32px 64px; display: flex; flex-direction: column; gap: 16px; }
.dgs-hero { display: flex; align-items: center; gap: 16px; }
.dgs-logo { width: 52px; height: 52px; border-radius: 14px; background: #f59e0b; color: #fff; display: grid; place-items: center; flex: none; box-shadow: 0 6px 18px rgba(245, 158, 11, .28); }
.dgs-hero h1 { font-size: 26px; font-weight: 700; margin: 0; letter-spacing: -.01em; }
.dgs-hero p { margin: 2px 0 0; color: var(--text-2); }
.dgs-ask { display: flex; align-items: center; gap: 10px; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 12px; padding: 7px 7px 7px 14px; color: var(--text-3); transition: border-color .12s, box-shadow .12s; }
.dgs-ask:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(var(--accent-rgb), .18); }
.dgs-ask-in { flex: 1; background: transparent; border: 0; outline: none; font-size: 15px; height: 36px; color: var(--text); min-width: 0; }
.dgs-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: -4px; }
.dgs-chip { height: 26px; padding: 0 11px; border-radius: 13px; border: 1px solid var(--line-2); background: transparent; color: var(--text-2); font-size: 12.5px; }
.dgs-chip:hover { border-color: var(--accent); color: var(--text); }
.dgs-hint { font-size: 12px; color: var(--text-3); padding-left: 4px; margin-top: -6px; }
.dgs-sec { display: flex; flex-direction: column; gap: 10px; margin-top: 8px; }
.dgs-sech { display: flex; align-items: center; gap: 8px; min-height: 28px; }
.dgs-sech h2 { font-size: 15px; font-weight: 600; margin: 0; color: var(--text-2); }
.dgs-docs, .dgs-tpls { display: grid; grid-template-columns: repeat(auto-fill, minmax(196px, 1fr)); gap: 12px; }
.dgs-doc, .dgs-tpl { display: flex; flex-direction: column; text-align: left; padding: 0; background: var(--bg-2); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; transition: border-color .1s, transform .1s; }
.dgs-doc:hover, .dgs-tpl:hover { border-color: var(--line-3); transform: translateY(-1px); }
.dgs-thumb { height: 128px; background: #fff; display: grid; place-items: center; overflow: hidden; border-bottom: 1px solid var(--line); }
.dgs-tpl .dgs-thumb { background: #fff; }
.dgs-svg { display: grid; place-items: center; width: 100%; height: 100%; padding: 8px; }
.dgs-svg svg { max-width: 100%; max-height: 100%; width: auto; height: auto; display: block; }
.dgs-blank { color: #9aa1ad; display: grid; place-items: center; width: 56px; height: 56px; border: 2px dashed #c9ced8; border-radius: 12px; }
.dgs-doc-meta { padding: 9px 12px 11px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dgs-doc-meta b { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dgs-doc-meta .dim { font-size: 12px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ---------- Workspace ---------- */
.dgw { flex: 1; display: flex; flex-direction: column; min-height: 0; container: dgw / inline-size; }
.dgw-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); flex: none; overflow-x: auto; scrollbar-width: none; }
.dgw-bar::-webkit-scrollbar { display: none; }
.dgw-title { background: transparent; border: 1px solid transparent; color: var(--text); font-weight: 600; font-size: 13.5px; padding: 4px 8px; border-radius: 6px; flex: 0 1 220px; width: 220px; min-width: 80px; text-overflow: ellipsis; }
.dgw-title:hover { border-color: var(--line-2); }
.dgw-title:focus { border-color: var(--accent); background: var(--bg-2); outline: none; }
.dgw-tools { flex: none; margin: 0 4px; }
.dgw-zoom { min-width: 58px; justify-content: center; font-variant-numeric: tabular-nums; }
@container dgw (max-width: 1100px) { .dgw-lbl > span { display: none; } .dgw-lbl { padding: 0 8px; } }
@container dgw (max-width: 760px) { .dgw-title { flex-basis: 120px; } }
.dgw-main { flex: 1; display: flex; min-height: 0; position: relative; }
.dgw-left { width: 232px; flex: none; border-right: 1px solid var(--line); background: var(--bg-1); display: flex; flex-direction: column; min-height: 0; }
.dgw-right { width: 268px; flex: none; border-left: 1px solid var(--line); background: var(--bg-1); overflow-y: auto; min-height: 0; }
.dgw-left.off, .dgw-right.off { display: none; }
@container dgw (max-width: 980px) { .dgw-right { width: 236px; } .dgw-left { width: 200px; } }
.dgw-center { flex: 1; min-width: 0; position: relative; display: flex; }
.dgw-pages { display: flex; align-items: center; gap: 4px; height: 34px; padding: 0 8px; border-top: 1px solid var(--line); background: var(--bg-1); flex: none; overflow-x: auto; scrollbar-width: none; }
.dgw-page { height: 24px; padding: 0 12px; border-radius: 6px; border: 1px solid transparent; background: transparent; color: var(--text-2); font-size: 12.5px; white-space: nowrap; flex: none; }
.dgw-page:hover { background: var(--bg-3); color: var(--text); }
.dgw-page.on { background: var(--bg-3); border-color: var(--line-2); color: var(--text); font-weight: 600; }
.dgw-hint { font-size: 12px; color: var(--text-3); white-space: nowrap; }
.dgw-check { position: absolute; right: 12px; top: 12px; width: min(420px, calc(100% - 24px)); max-height: 60%; display: flex; flex-direction: column; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 10px; box-shadow: var(--shadow); z-index: 5; }
.dgw-check-h { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 12px; border-bottom: 1px solid var(--line); font-size: 13px; }
.dgw-check-list { overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 2px; }
.dgw-issue { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 7px; font-size: 12.5px; line-height: 1.35; }
.dgw-issue:hover { background: var(--bg-3); }
.dgw-issue > svg { flex: none; }
.dgw-issue.warn > svg { color: var(--warn); }
.dgw-issue.tip > svg { color: var(--accent); }
.dgw-issue .btn { flex: none; }

/* ---------- Canvas ---------- */
.dg-canvas { flex: 1; position: relative; overflow: hidden; outline: none; touch-action: none; user-select: none; -webkit-user-select: none; }
.dg-svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; overflow: visible; }
.dg-canvas.tool-hand .dg-svg { cursor: grab; }
.dg-ui { pointer-events: auto; }
.dg-ta { position: absolute; z-index: 3; resize: none; border: 0; outline: none; overflow: hidden; margin: 0; box-sizing: content-box; white-space: pre-wrap; word-break: break-word; background: transparent; caret-color: #2f6bff; }
.dg-ta.lbl { border-radius: 4px; box-shadow: 0 0 0 1.5px #2f6bff; box-sizing: border-box; }
.dg-canvas.dark .dg-ta { caret-color: #9cc0ff; }
.dg-tip { position: absolute; z-index: 4; pointer-events: none; background: rgba(17, 24, 39, .88); color: #fff; font-size: 11.5px; padding: 3px 7px; border-radius: 5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dg-ghost { position: fixed; z-index: 1000; pointer-events: none; opacity: .55; width: 44px; height: 44px; transform: scale(.9); transition: transform .1s, opacity .1s; }
.dg-ghost.in { opacity: .9; transform: scale(1.15); }
.dg-ghost svg { width: 44px; height: 44px; display: block; }

/* ---------- Library ---------- */
.dgl { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.dgl-search { display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 9px; margin: 10px 10px 6px; border-radius: 7px; background: var(--bg-3); border: 1px solid var(--line); color: var(--text-3); flex: none; }
.dgl-search:focus-within { border-color: var(--accent); }
.dgl-q { flex: 1; border: 0; background: none; outline: none; height: 28px; font-size: 12.5px; color: var(--text); min-width: 0; }
.dgl-list { flex: 1; overflow-y: auto; padding: 0 8px 16px; min-height: 0; }
.dgl-sec { margin-bottom: 2px; }
.dgl-cat { display: flex; align-items: center; gap: 4px; width: 100%; height: 28px; padding: 0 4px; background: none; border: 0; color: var(--text-2); font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; border-radius: 6px; }
.dgl-cat:hover { color: var(--text); background: var(--bg-3); }
.dgl-chev { transition: transform .12s; color: var(--text-3); }
.dgl-cat.open .dgl-chev { transform: rotate(90deg); }
.dgl-sub { font-size: 11.5px; color: var(--text-3); margin: 10px 4px 4px; text-transform: uppercase; letter-spacing: .04em; font-weight: 600; }
.dgl-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(46px, 1fr)); gap: 3px; padding: 2px 0 8px; }
.dgl-item { height: 46px; display: grid; place-items: center; background: transparent; border: 1px solid transparent; border-radius: 8px; padding: 0; color: var(--text-2); cursor: grab; touch-action: none; }
.dgl-item:hover { background: var(--bg-3); border-color: var(--line-2); }
.dgl-item:active { cursor: grabbing; }
.dgl-item > span { display: grid; place-items: center; pointer-events: none; }
.dgl-item svg { display: block; }
.dgl-more { cursor: pointer; }
.dgl-none { padding: 14px 6px; color: var(--text-3); font-size: 12.5px; }
.dgi { display: flex; flex-direction: column; gap: 6px; }
.dgi .dgl-search { margin: 0; }
.dgi-grid { display: grid; grid-template-columns: repeat(8, 1fr); gap: 2px; max-height: 320px; overflow-y: auto; }
.dgi-ic { height: 36px; display: grid; place-items: center; background: none; border: 1px solid transparent; border-radius: 6px; color: var(--text-2); padding: 0; }
.dgi-ic:hover { background: var(--bg-3); border-color: var(--line-2); color: var(--text); }

/* ---------- Format panel ---------- */
.dgf { padding: 4px 0 24px; font-size: 12.5px; }
.dgf-part + .dgf-part { border-top: 1px solid var(--line); margin-top: 6px; }
.dgf-title { display: flex; align-items: center; gap: 8px; padding: 10px 12px 4px; min-height: 40px; }
.dgf-title b { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dgf-swap { display: inline-flex; align-items: center; gap: 2px; height: 32px; padding: 0 4px 0 2px; border: 1px solid var(--line-2); border-radius: 7px; background: var(--bg-2); color: var(--text-3); flex: none; }
.dgf-swap:hover { border-color: var(--line-3); }
.dgf-swap > span { display: grid; place-items: center; }
.dgf-swapgrid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 3px; }
.dgf-sec { padding: 8px 12px; display: flex; flex-direction: column; gap: 8px; }
.dgf-sec + .dgf-sec { border-top: 1px solid var(--line); }
.dgf-h { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--text-3); }
.dgf-row { display: flex; align-items: center; gap: 8px; min-height: 28px; }
.dgf-lbl { width: 58px; flex: none; color: var(--text-2); }
.dgf-ctl { flex: 1; display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
.dgf-ctl .select { min-width: 0; flex: 1; }
.dgf-note { color: var(--text-3); font-size: 12px; line-height: 1.4; }
.dgf-btns { display: flex; flex-wrap: wrap; gap: 6px; }
.dgf-tones { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.dgf-tone { width: 20px; height: 20px; border-radius: 50%; border: 1px solid rgba(0, 0, 0, .12); padding: 0; flex: none; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .25); }
.dgf-tone:hover { transform: scale(1.12); }
.dgf-tone.on { box-shadow: 0 0 0 2px var(--bg-1), 0 0 0 4px var(--accent); }
.dgf-tone.none { background: linear-gradient(135deg, transparent 45%, #ef4444 46%, #ef4444 54%, transparent 55%), var(--bg-2); border-color: var(--line-3); }
.dgf-tones .color-input { margin-left: 2px; }
.dgf-themes { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
.dgf-theme { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 5px 4px 6px; border: 1px solid var(--line); border-radius: 9px; background: var(--bg-2); color: var(--text-2); font-size: 12px; }
.dgf-theme:hover { border-color: var(--line-3); color: var(--text); }
.dgf-theme.on { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); color: var(--text); }
.dgf-tprev svg { display: block; border-radius: 6px; }
.dgf-in { width: 100%; height: 28px; border-radius: 6px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); padding: 0 8px; font-size: 12.5px; outline: none; min-width: 0; }
.dgf-in:focus { border-color: var(--accent); }
.dgf-tg { display: flex; gap: 2px; }
.dgf-geo { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.dgf-gn { display: flex; align-items: center; gap: 6px; color: var(--text-3); }
.dgf-gn span { width: 12px; font-weight: 600; }
.dgf-gn.off { opacity: .5; pointer-events: none; }
.dgf-align { display: flex; flex-wrap: wrap; gap: 2px; }
.dgf-lane { display: flex; align-items: center; gap: 4px; }
.dgf-head { display: inline-flex; align-items: center; gap: 2px; height: 28px; padding: 0 4px; border: 1px solid var(--line-2); border-radius: 6px; background: var(--bg-2); color: var(--text-3); }
.dgf-head:hover { border-color: var(--line-3); }
.dgf-head > span { display: grid; place-items: center; }
.dgf-dash { color: var(--text-3); }
.dgf-tips { margin: 8px 12px 0; padding: 10px 12px; border-radius: 9px; background: var(--bg-2); border: 1px solid var(--line); color: var(--text-2); font-size: 12px; line-height: 1.45; }
.dgf-tips ul { margin: 6px 0 0; padding-left: 16px; display: flex; flex-direction: column; gap: 4px; }

/* ---------- Dialogs ---------- */
.dgd { display: flex; flex-direction: column; gap: 10px; }
.dgd-in { width: 100%; border-radius: 8px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); padding: 9px 11px; font: inherit; font-size: 13.5px; line-height: 1.45; resize: vertical; outline: none; }
.dgd-in:focus { border-color: var(--accent); }
.dgd-in.mono { font-family: var(--mono); font-size: 12.5px; }
.dgx { display: flex; flex-direction: column; gap: 10px; }
.dgx-md { max-height: 55vh; overflow-y: auto; line-height: 1.55; }
.dgx-list { display: flex; flex-direction: column; gap: 6px; }
.dgx-row { display: flex; align-items: center; gap: 8px; }
.dgx-lbl { font-size: 11.5px; font-weight: 700; color: var(--text-2); background: var(--bg-3); border-radius: 5px; padding: 2px 6px; flex: none; }
.dgx-in { flex: 1; height: 30px; border-radius: 6px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); padding: 0 9px; outline: none; min-width: 0; }
.dgx-in:focus { border-color: var(--accent); }
`;
