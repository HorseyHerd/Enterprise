export const EDITOR_CSS = `
.ed { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.ed-toolbar { gap: 4px; min-height: 44px; }
.ed-toolbar > * { flex: none; }
.ed-upper { display: flex; flex: 1; min-height: 120px; }
.ed-left { width: 290px; overflow: hidden; }
.ed-right { width: 320px; overflow-y: auto; overflow-x: hidden; }
.ed-center { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.ed-preview-col { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.ed-preview { flex: 1; position: relative; display: grid; place-items: center; background: #050608; min-height: 0; overflow: hidden; }
:root[data-theme="light"] .ed-preview { background: #1b1d22; }
.ed-preview-box { position: relative; box-shadow: 0 8px 40px rgba(0,0,0,.5); }
.ed-canvas { display: block; background: #000; }
.ed-overlay { position: absolute; inset: 0; touch-action: none; }
.ed-empty { position: absolute; inset: 0; display: grid; place-items: center; background: #050608; color: #c9ced8; }
.ed-empty .empty-title { color: #fff; } .ed-empty .empty-text { color: #9aa1ad; }
.ed-transport { display: flex; align-items: center; gap: 4px; padding: 6px 10px; background: var(--bg-1); border-top: 1px solid var(--line); flex: none; container: ed-transport / inline-size; overflow-x: auto; scrollbar-width: none; }
.ed-transport > * { flex-shrink: 0; }
/* Narrow previews (phones, tablets with panels open): the length and the scopes button go first, so the time never
   runs into the buttons next to it; anything that still doesn't fit scrolls sideways. */
@container ed-transport (max-width: 560px) { .ed-dur, .ed-tc-h.zero { display: none; } .ed-timebox { margin-left: 4px; } .ed-transport .ed-scopes-btn { display: none; } }
@container ed-transport (max-width: 440px) { .ed-transport .ed-skip { display: none; } .ed-transport .ed-quality { width: 114px; } .ed-transport .ed-timebox { margin-left: 2px; } }
@media (max-width: 760px) { .ed-transport { gap: 1px; padding-left: 6px; padding-right: 6px; } }
.ed-play { width: 36px !important; height: 32px; border-radius: 8px; }
.ed-timebox { display: flex; align-items: baseline; gap: 6px; margin-left: 10px; font-family: var(--mono); flex: none; white-space: nowrap; }
.ed-time { font-size: 14px; font-weight: 600; color: var(--text); cursor: text; border-radius: 4px; padding: 1px 3px; margin: -1px -3px; font-variant-numeric: tabular-nums; }
.ed-time:hover { background: var(--bg-3); }
.ed-time-input { width: 12ch; font: inherit; color: inherit; background: var(--bg-1); border: 1px solid var(--accent); border-radius: 4px; padding: 0 3px; outline: none; }
.ed-dur { font-size: 12px; color: var(--text-3); font-variant-numeric: tabular-nums; }
.ed-rate-note { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 8px 12px; border-bottom: 1px solid var(--line); }
.ed-rate-note:empty { display: none; }
.ed-quality { width: 140px; height: 28px; font-size: 12px; }
.ed-timeline { height: 260px; flex: none; border-top: 1px solid var(--line); min-height: 140px; }
/* Short screens (phones held sideways): the timeline gives the preview more of the height. */
@media (max-height: 500px) { .ed-timeline { max-height: 36vh; min-height: 96px; } .ed-upper { min-height: 150px; } .ed-transport { padding-top: 3px; padding-bottom: 3px; } }
.ed-media { display: flex; flex-direction: column; gap: 10px; padding: 12px; }
.ed-media-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 8px; }
.ed-tile { border-radius: 8px; overflow: hidden; border: 1px solid var(--line); background: var(--bg-2); cursor: grab; }
.ed-tile:hover { border-color: var(--accent); }
.ed-tile-thumb { aspect-ratio: 16/10; background: var(--bg-4) center/cover; display: grid; place-items: center; color: var(--text-3); }
.ed-tile-name { font-size: 11px; padding: 4px 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text-2); }
.ed-tile { position: relative; }
.ed-proxy-badge { display: none; position: absolute; top: 5px; left: 5px; font-size: 9px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; padding: 1px 5px; border-radius: 4px; background: rgba(0,0,0,.62); color: #fff; pointer-events: none; }
.ed-tile.has-proxy .ed-proxy-badge { display: block; }
.ed-proxy-bar { display: none; position: absolute; left: 6px; right: 6px; bottom: 26px; height: 4px; border-radius: 2px; background: rgba(0,0,0,.45); overflow: hidden; pointer-events: none; }
.ed-proxy-bar i { display: block; height: 100%; width: 0; background: var(--accent); transition: width .25s; }
.ed-tile.making-proxy .ed-proxy-bar { display: block; }
.ed-media .toggle { font-size: 12px; }
.ed-media > .row > .small { white-space: nowrap; }
.ed-media-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 30px 12px; color: var(--text-3); text-align: center; border: 1px dashed var(--line-2); border-radius: 10px; }
.ed-inspector { display: flex; flex-direction: column; min-height: 100%; }
.ed-insp-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--line); font-weight: 600; }
.ed-insp-head .ico { color: var(--accent); }
.ed-insp-empty { padding: 24px 16px; color: var(--text-3); text-align: center; }
.ed-left-tabs { flex: none; }
.ed-left-body { flex: 1; overflow-y: auto; min-height: 0; }
.ed-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; padding: 12px; }
.ed-card { display: flex; flex-direction: column; gap: 6px; padding: 0; border-radius: 8px; border: 1px solid var(--line); background: var(--bg-2); overflow: hidden; color: var(--text-2); font-size: 12px; text-align: center; }
.ed-card:hover { border-color: var(--accent); color: var(--text); }
.ed-card-thumb { height: 62px; display: grid; place-items: center; background: #0b0d12; color: #fff; font-weight: 800; overflow: hidden; }
.ed-card span { padding: 0 6px 7px; }
.ed-kf-row { display: flex; align-items: center; gap: 6px; }
.ed-kf-btn { width: 22px; height: 22px; border-radius: 4px; border: 0; background: transparent; color: var(--text-3); display: grid; place-items: center; padding: 0; }
.ed-kf-btn:hover { color: var(--text); background: var(--bg-4); }
.ed-kf-btn.on { color: #ffd84d; }
.ed-fx-item { border: 1px solid var(--line); border-radius: 10px; background: var(--bg-2); margin-bottom: 8px; }
.ed-fx-head { display: flex; align-items: center; gap: 6px; padding: 6px 6px 6px 10px; font-weight: 600; font-size: 12.5px; }
.ed-fx-body { padding: 4px 12px 12px; display: flex; flex-direction: column; gap: 10px; }
.ed-fx-more-head { display: flex; align-items: center; gap: 6px; align-self: flex-start; background: none; border: 0; padding: 2px 0; color: var(--text-2); font: inherit; font-size: 12px; cursor: pointer; }
.ed-fx-more-head:hover { color: var(--text); }
.ed-fx-more-head svg { transition: transform .15s; }
.ed-fx-more-head.open svg { transform: rotate(90deg); }
.ed-fx-more { display: none; flex-direction: column; gap: 10px; padding-left: 8px; border-left: 2px solid var(--line); }
.ed-fx-more.open { display: flex; }
.ed-key-tools { gap: 6px; }
.ed-key-view { flex: 1; }
.ed-key-view button { flex: 1; }
.ed-fx-browser .list-row { font-size: 12.5px; }
.ed-fx-cat { font-size: 11px; font-weight: 700; color: var(--text-3); padding: 10px 12px 4px; letter-spacing: .02em; }
.ed-ai-hint { display: flex; gap: 8px; align-items: flex-start; padding: 10px 12px; margin: 10px 12px; border-radius: 10px; background: rgba(var(--accent-rgb), .1); border: 1px solid rgba(var(--accent-rgb), .3); font-size: 12.5px; color: var(--text-2); }
.ed-ai-hint .ico { color: var(--accent); margin-top: 1px; }
`;
