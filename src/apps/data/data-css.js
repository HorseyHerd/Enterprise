// Styles for Enterprise Data. Chart styles first (charts.js draws the SVG; these style the tooltip and
// hover states), then the app.
export const CHART_CSS = `
:root { --dc-surface: #171a1f; }
:root[data-theme="light"] { --dc-surface: #ffffff; }
.dc-chart { position: relative; outline: none; user-select: none; -webkit-user-select: none; }
.dc-chart svg { display: block; overflow: visible; }
.dc-chart:focus-visible { box-shadow: 0 0 0 2px var(--accent, #94a3b8); border-radius: 6px; }
.dc-chart .dc-mark { transition: filter .12s ease, opacity .12s ease; }
.dc-chart .dc-mark.dc-hot { filter: brightness(1.12) saturate(1.05); }
:root[data-theme="light"] .dc-chart .dc-mark.dc-hot { filter: brightness(1.08) saturate(1.1); }
.dc-chart .dc-legend-item:hover text { fill: var(--text, #e9ebf0); }
.dc-tip { position: absolute; left: 0; top: 0; z-index: 5; pointer-events: none; min-width: 120px; max-width: 280px;
  padding: 8px 10px; border-radius: 8px; background: var(--bg-3, #1e2127); color: var(--text, #e9ebf0);
  border: 1px solid var(--line-2, #343944); box-shadow: 0 8px 24px rgba(0,0,0,.28); font-size: 12px; line-height: 1.35; }
:root[data-theme="light"] .dc-tip { background: #ffffff; border-color: rgba(11,11,11,.12); box-shadow: 0 8px 24px rgba(15,23,42,.14); }
.dc-tip[hidden] { display: none; }
.dc-tip-h { color: var(--text-2, #aab0bc); font-size: 11px; margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dc-tip-r { display: flex; align-items: center; gap: 7px; white-space: nowrap; padding: 1px 0; }
.dc-tip-r b { font-weight: 600; font-variant-numeric: tabular-nums; color: var(--text, #e9ebf0); }
.dc-tip-r span { color: var(--text-2, #aab0bc); overflow: hidden; text-overflow: ellipsis; }
.dc-tip-r.muted b { font-weight: 500; color: var(--text-2, #aab0bc); }
.dc-tip-f { margin-top: 4px; color: var(--text-3, #737a87); font-size: 11px; }
.dc-key { flex: none; width: 12px; height: 2px; border-radius: 1px; background: var(--c); }
.dc-key.dash { background: repeating-linear-gradient(90deg, var(--c) 0 4px, transparent 4px 6px); }
`;

export const APP_CSS = `
.dt { display: flex; flex-direction: column; height: 100%; min-height: 0; position: relative; }

/* ---------- Start screen ---------- */
.dts { flex: 1; overflow-y: auto; min-height: 0; }
.dts-in { max-width: 1120px; margin: 0 auto; padding: 36px 32px 64px; display: flex; flex-direction: column; gap: 16px; }
.dts-hero { display: flex; align-items: center; gap: 16px; }
.dts-logo { width: 52px; height: 52px; border-radius: 14px; background: #6366f1; color: #fff; display: grid; place-items: center; flex: none; box-shadow: 0 6px 18px rgba(99, 102, 241, .3); }
.dts-hero h1 { font-size: 26px; font-weight: 700; margin: 0; letter-spacing: -.01em; }
.dts-hero p { margin: 2px 0 0; color: var(--text-2); }
.dts-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.dts-hint { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-3); margin-top: -4px; }
.dts-sec { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; }
.dts-sech { display: flex; align-items: baseline; gap: 10px; min-height: 28px; }
.dts-sech h2 { font-size: 15px; font-weight: 600; margin: 0; color: var(--text-2); }
.dts-sech .dim { font-size: 12.5px; color: var(--text-3); }
.dts-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 12px; }
.dts-book, .dts-sample { display: flex; flex-direction: column; text-align: left; padding: 0; background: var(--bg-2); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; transition: border-color .1s, transform .1s; color: var(--text); }
.dts-book:hover, .dts-sample:hover { border-color: var(--line-3); transform: translateY(-1px); }
.dts-thumb { height: 126px; background: #fff; display: grid; place-items: center; overflow: hidden; border-bottom: 1px solid var(--line); }
.dts-thumb img { width: 100%; height: 100%; object-fit: contain; display: block; padding: 6px; }
.dts-ph { color: #9aa1ad; display: grid; place-items: center; width: 56px; height: 56px; border: 2px dashed #c9ced8; border-radius: 12px; }
.dts-meta { padding: 9px 12px 11px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dts-meta b { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dts-meta .dim { font-size: 12px; color: var(--text-3); line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

/* ---------- Workspace ---------- */
.dtw { flex: 1; display: flex; flex-direction: column; min-height: 0; container: dtw / inline-size; }
.dtw-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); flex: none; min-width: 0; }
.dtw-title { background: transparent; border: 1px solid transparent; color: var(--text); font-weight: 600; font-size: 13.5px; padding: 4px 8px; border-radius: 6px; flex: 0 1 200px; width: 200px; min-width: 70px; text-overflow: ellipsis; }
.dtw-title:hover { border-color: var(--line-2); }
.dtw-title:focus { border-color: var(--accent); background: var(--bg-2); outline: none; }
.dtw-ask { flex: 1 1 420px; max-width: 620px; min-width: 160px; display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 3px 0 10px; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 9px; color: var(--accent); transition: border-color .12s, box-shadow .12s; }
.dtw-ask:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(var(--accent-rgb), .16); }
.dtw-ask-in { flex: 1; min-width: 0; background: transparent; border: 0; outline: none; color: var(--text); font-size: 13px; height: 30px; }
.dtw-ask-in::placeholder { color: var(--text-3); }
.dtw-ask.busy { background-image: linear-gradient(90deg, transparent, rgba(var(--accent-rgb), .14), transparent); background-size: 200% 100%; animation: dtw-busy 1.1s linear infinite; }
.dtw-ask.busy .btn { pointer-events: none; opacity: .6; }
@keyframes dtw-busy { from { background-position: 100% 0; } to { background-position: -100% 0; } }
@container dtw (max-width: 900px) { .dtw-bar .btn:not(.btn-icon) > span { display: none; } .dtw-title { flex-basis: 120px; } }
.dtw-main { flex: 1; display: flex; min-height: 0; position: relative; }
.dtw-views { flex: 1; min-width: 0; display: flex; position: relative; }
.dtw-views > * { flex: 1; min-width: 0; }
.dtw-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; color: var(--text-3); }
.dt-busy { position: absolute; inset: 0; z-index: 40; display: grid; place-items: center; background: rgba(0, 0, 0, .28); }
.dt-busyc { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-radius: 10px; background: var(--bg-2); border: 1px solid var(--line-2); box-shadow: var(--shadow); font-size: 13.5px; color: var(--text); }
.dtw-tabs { display: flex; align-items: center; gap: 4px; height: 36px; padding: 0 6px 0 8px; border-top: 1px solid var(--line); background: var(--bg-1); flex: none; }
.dtw-tabs[hidden] { display: none; }
.dtw-tabstrip { position: relative; display: flex; align-items: center; gap: 3px; height: 100%; min-width: 0; flex: 0 1 auto; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.dtw-tabstrip::-webkit-scrollbar { display: none; }
.dtw-tabs > .btn[hidden] { display: none; }
.dtw-tab { display: inline-flex; align-items: center; gap: 6px; height: 26px; max-width: 220px; padding: 0 11px; border-radius: 6px; border: 1px solid transparent; background: transparent; color: var(--text-2); font-size: 12.5px; white-space: nowrap; flex: none; }
.dtw-tab > span { overflow: hidden; text-overflow: ellipsis; }
.dtw-tab:hover { background: var(--bg-3); color: var(--text); }
.dtw-tab.on { background: var(--bg-3); border-color: var(--line-2); color: var(--text); font-weight: 600; }
.dtw-tab.on .ico { color: var(--accent); }
.dtw-tab.drop { box-shadow: inset 2px 0 0 var(--accent); }
.dtw-paste { width: 100%; min-height: 200px; font-family: var(--mono); font-size: 12px; resize: vertical; }

/* ---------- The table grid ---------- */
.dgr { position: absolute; inset: 0; outline: none; background: var(--bg); }
.dgr-scroll { position: absolute; inset: 0; overflow: auto; overscroll-behavior: contain; }
.dgr-sizer { position: relative; min-width: 100%; }
.dgr-head { position: sticky; top: 0; z-index: 3; background: var(--bg-1); }
.dgr-hrow, .dgr-prow, .dgr-row { display: flex; }
.dgr-hc { flex: none; position: relative; display: flex; align-items: center; gap: 6px; padding: 0 2px 0 9px; height: 100%; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); background: var(--bg-1); font-size: 12.5px; font-weight: 600; color: var(--text); cursor: pointer; min-width: 0; }
.dgr-hc:hover { background: var(--bg-2); }
.dgr-hc.on { background: rgba(var(--accent-rgb), .1); box-shadow: inset 0 -2px 0 var(--accent); }
.dgr-hc.calc .dgr-ht { color: var(--accent); }
.dgr-hc[draggable="true"] { cursor: grab; }
.dgr-ht { display: inline-flex; color: var(--text-3); flex: none; }
.dgr-hn { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dgr-hs { color: var(--accent); flex: none; }
.dgr-hm { flex: none; width: 22px; height: 22px; display: grid; place-items: center; border: 0; border-radius: 5px; background: transparent; color: var(--text-3); opacity: 0; }
.dgr-hc:hover .dgr-hm, .dgr-hc.on .dgr-hm, .dgr-hm:focus-visible { opacity: 1; }
.dgr-hm:hover { background: var(--bg-4); color: var(--text); }
.dgr-grip { position: absolute; right: -4px; top: 0; bottom: 0; width: 8px; cursor: col-resize; z-index: 2; }
.dgr-grip:hover { background: linear-gradient(90deg, transparent 3px, var(--accent) 3px, var(--accent) 5px, transparent 5px); }
.dgr-rn { position: sticky; left: 0; z-index: 2; justify-content: flex-end; text-align: right; color: var(--text-3); font-size: 11.5px; font-variant-numeric: tabular-nums; cursor: default; }
.dgr-hc.dgr-rn, .dgr-pc.dgr-rn { z-index: 4; background: var(--bg-1); }
.dgr-pc { flex: none; height: 100%; padding: 5px 9px 4px; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line-2); background: var(--bg-1); cursor: pointer; overflow: hidden; }
.dgr-pc:hover { background: var(--bg-2); }
.dgr-pw { display: flex; flex-direction: column; gap: 3px; height: 100%; justify-content: flex-end; }
.dgr-ph { display: block; }
.dgr-ph rect { fill: rgba(var(--accent-rgb), .55); }
.dgr-pt { font-size: 11px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
.dgr-pm { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--warn); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dgr-pb { display: flex; gap: 2px; height: 8px; border-radius: 3px; overflow: hidden; }
.dgr-pb > span { background: rgb(var(--accent-rgb)); min-width: 2px; }
.dgr-pb > span.rest { background: var(--bg-4); opacity: 1 !important; }
.dgr-body { position: relative; will-change: transform; }
.dgr-row { height: 28px; }
.dgr-row.alt > .dgr-c { background: color-mix(in srgb, var(--bg-1) 55%, var(--bg)); }
.dgr-c { flex: none; height: 28px; line-height: 27px; padding: 0 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); font-size: 13px; background: var(--bg); color: var(--text); cursor: cell; }
.dgr-c.dgr-rn { padding: 0 8px; background: var(--bg-1); }
.dgr-row.alt > .dgr-c.dgr-rn { background: var(--bg-1); }
.dgr-c.dgr-num { text-align: right; font-variant-numeric: tabular-nums; }
.dgr-c.miss::before { content: '–'; color: var(--text-3); }
.dgr-c.bad { color: var(--warn); font-style: italic; text-decoration: underline wavy color-mix(in srgb, var(--warn) 60%, transparent); text-underline-offset: 3px; }
.dgr-c.on { background: color-mix(in srgb, rgb(var(--accent-rgb)) 7%, var(--bg)); }
.dgr-c.sel { background: color-mix(in srgb, rgb(var(--accent-rgb)) 18%, var(--bg)) !important; }
.dgr-c.cur { box-shadow: inset 0 0 0 2px var(--accent); }
.dgr-empty { position: absolute; inset: 0; display: grid; place-items: center; color: var(--text-3); font-size: 13px; padding: 24px; text-align: center; pointer-events: none; }
.dgr-empty[hidden] { display: none; }

/* ---------- Table view ---------- */
.dtv { display: flex; min-height: 0; }
.dtv-center { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.dtv-bar { display: flex; align-items: center; gap: 4px; padding: 6px 10px; border-bottom: 1px solid var(--line); flex: none; flex-wrap: wrap; }
.dtv-count { font-size: 12px; color: var(--text-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.dtv-banner { display: flex; align-items: center; gap: 8px; padding: 6px 12px; font-size: 12.5px; background: rgba(var(--accent-rgb), .1); color: var(--text); border-bottom: 1px solid var(--line); flex: none; }
.dtv-banner[hidden] { display: none; }
.dtv-grid { flex: 1; min-height: 0; position: relative; }
.dtv-side { width: 290px; flex: none; border-left: 1px solid var(--line); background: var(--bg-1); overflow-y: auto; display: flex; flex-direction: column; }
@container dtw (max-width: 980px) { .dtv-side { width: 250px; } }
.dtv-colbox { padding: 10px 12px 12px; border-bottom: 1px solid var(--line); display: flex; flex-direction: column; gap: 9px; }
.dtv-colh { display: flex; align-items: center; gap: 8px; color: var(--text-2); }
.dtv-colname { flex: 1; min-width: 0; font-weight: 600; font-size: 14px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dtv-row2 { display: flex; gap: 6px; align-items: center; }
.dtv-type { flex: 1; min-width: 0; }
.dtv-formula code { display: block; font-family: var(--mono); font-size: 11.5px; background: var(--bg-3); border-radius: 6px; padding: 6px 8px; white-space: pre-wrap; word-break: break-word; color: var(--text-2); }
.dtv-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.dtv-stat { display: flex; flex-direction: column; gap: 1px; background: var(--bg-2); border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px; min-width: 0; }
.dtv-stat span { font-size: 11px; color: var(--text-3); }
.dtv-stat b { font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dtv-top { display: flex; flex-direction: column; gap: 2px; }
.dtv-topr { display: grid; grid-template-columns: 1fr auto; grid-template-rows: auto 4px; column-gap: 8px; row-gap: 3px; align-items: center; text-align: left; padding: 5px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--text); font-size: 12.5px; }
.dtv-topr:hover { background: var(--bg-3); }
.dtv-topv { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dtv-topn { color: var(--text-3); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.dtv-topb { grid-column: 1 / -1; height: 4px; border-radius: 2px; background: var(--bg-4); overflow: hidden; }
.dtv-topb > i { display: block; height: 100%; background: rgb(var(--accent-rgb)); border-radius: 2px; }
.dtv-colacts { display: flex; gap: 4px; flex-wrap: wrap; }
.dtv-hint { display: flex; gap: 8px; align-items: flex-start; font-size: 12px; line-height: 1.4; color: var(--text-3); padding: 2px 0; }
.dtv-hint .ico { flex: none; margin-top: 1px; }
.dtv-steps { padding: 8px 8px 16px; display: flex; flex-direction: column; gap: 2px; }
.dtv-sech { display: flex; align-items: center; gap: 6px; padding: 2px 4px 6px; font-size: 11.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--text-3); }
.dtv-step { display: flex; align-items: flex-start; gap: 8px; padding: 6px 6px 6px 8px; border-radius: 7px; font-size: 12.5px; line-height: 1.35; color: var(--text); cursor: pointer; border: 1px solid transparent; outline: none; }
.dtv-step > .ico { flex: none; margin-top: 1px; color: var(--text-3); }
.dtv-step:hover { background: var(--bg-3); }
.dtv-step:focus-visible { border-color: var(--accent); }
.dtv-step.on { background: rgba(var(--accent-rgb), .12); border-color: rgba(var(--accent-rgb), .4); }
.dtv-step.off .dtv-stepd { text-decoration: line-through; color: var(--text-3); }
.dtv-step.err > .ico { color: var(--danger); }
.dtv-step.src { cursor: default; background: var(--bg-2); border-color: var(--line); margin-bottom: 4px; }
.dtv-step.src:hover { background: var(--bg-2); }
.dtv-stept { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dtv-stept b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dtv-stept .dim { font-size: 11.5px; color: var(--text-3); }
.dtv-stepd { word-break: break-word; }
.dtv-steperr { display: flex; align-items: flex-start; gap: 4px; color: var(--danger); font-size: 11.5px; }
.dtv-steperr .ico { flex: none; margin-top: 1px; }
.dtv-stepb { display: flex; gap: 0; opacity: 0; flex: none; }
.dtv-step:hover .dtv-stepb, .dtv-step:focus-within .dtv-stepb, .dtv-step.off .dtv-stepb { opacity: 1; }

/* ---------- Forms, filter and formula pickers ---------- */
.dtf { display: flex; flex-direction: column; gap: 12px; }
.dtf-row { display: flex; flex-direction: column; gap: 5px; }
.dtf-label { font-size: 12px; font-weight: 600; color: var(--text-2); }
.dtf-hint { font-size: 11.5px; color: var(--text-3); line-height: 1.4; }
.dtf-err { color: var(--danger); font-size: 12px; }
.dtf-checks { display: flex; flex-wrap: wrap; gap: 4px 12px; max-height: 180px; overflow-y: auto; padding: 2px; }
.dtf-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; cursor: pointer; }
.dfe-wrap { display: flex; flex-direction: column; gap: 8px; }
.dfe-h { display: flex; align-items: center; gap: 7px; font-size: 13px; color: var(--text-2); }
.dfe-h b { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dfe-modes { display: flex; gap: 2px; background: var(--bg-3); border-radius: 7px; padding: 2px; }
.dfe-modes button { flex: 1; height: 24px; border: 0; border-radius: 5px; background: transparent; color: var(--text-2); font-size: 12px; }
.dfe-modes button.on { background: var(--bg-1); color: var(--text); font-weight: 600; box-shadow: var(--shadow-sm); }
.dfe { display: flex; flex-direction: column; gap: 6px; }
.dfe-search { width: 100%; }
.dfe-links { display: flex; gap: 10px; font-size: 12px; }
.dfe-link { border: 0; background: transparent; color: var(--accent); padding: 0; font-size: 12px; }
.dfe-link:hover { text-decoration: underline; }
.dfe-list { max-height: 240px; overflow-y: auto; display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 7px; padding: 3px; }
.dfe-item { display: flex; align-items: center; gap: 7px; padding: 4px 6px; border-radius: 5px; font-size: 12.5px; cursor: pointer; }
.dfe-item:hover { background: var(--bg-3); }
.dfe-v { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dfe-n { color: var(--text-3); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.dfe-none { padding: 10px; text-align: center; color: var(--text-3); font-size: 12px; }
.dfe-cond { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.dfe-cond > .input, .dfe-cond > .select { flex: 1 1 110px; min-width: 0; }
.dfe-range { width: 100%; font-size: 11.5px; color: var(--text-3); }
.dfe-f { display: flex; align-items: center; gap: 6px; padding-top: 4px; }
.dtx { display: grid; grid-template-columns: minmax(0, 1fr) 250px; gap: 16px; min-height: 340px; }
.dtx-main { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.dtx-side { display: flex; flex-direction: column; gap: 7px; min-width: 0; min-height: 0; }
.dtx-f { width: 100%; font-family: var(--mono); font-size: 13px; resize: vertical; min-height: 72px; }
.dtx-cols { display: flex; flex-wrap: wrap; gap: 4px; max-height: 96px; overflow-y: auto; }
.dtx-chip { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px; border-radius: 12px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text-2); font-size: 12px; max-width: 200px; }
.dtx-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dtx-chip:hover { border-color: var(--accent); color: var(--text); }
.dtx-help { flex: 1; overflow-y: auto; max-height: 330px; border: 1px solid var(--line); border-radius: 8px; padding: 4px; }
.dtx-g summary { cursor: pointer; padding: 5px 6px; font-size: 12.5px; font-weight: 600; border-radius: 5px; }
.dtx-g summary:hover { background: var(--bg-3); }
.dtx-fn { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; width: 100%; text-align: left; padding: 5px 8px; border: 0; border-radius: 5px; background: transparent; color: var(--text); }
.dtx-fn:hover { background: var(--bg-3); }
.dtx-fn code { font-family: var(--mono); font-size: 11.5px; color: var(--accent); }
.dtx-fn span { font-size: 11.5px; color: var(--text-3); }
.dtx-prev { min-height: 56px; background: var(--bg-2); border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; font-size: 12.5px; display: flex; flex-direction: column; gap: 6px; }
.dtx-ok, .dtx-bad { display: flex; align-items: flex-start; gap: 6px; line-height: 1.35; }
.dtx-ok .ico { color: var(--ok); flex: none; margin-top: 1px; }
.dtx-bad { color: var(--danger); }
.dtx-bad .ico { flex: none; margin-top: 1px; }
.dtx-vals { display: flex; flex-wrap: wrap; gap: 4px; }
.dtx-vals span { font-family: var(--mono); font-size: 11.5px; background: var(--bg-3); border-radius: 5px; padding: 2px 6px; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ---------- Chart builder ---------- */
.dcv { display: flex; min-height: 0; }
.dcv-fields { width: 220px; flex: none; border-right: 1px solid var(--line); background: var(--bg-1); display: flex; flex-direction: column; min-height: 0; }
.dcv-fh { display: flex; align-items: center; gap: 7px; padding: 10px 12px 8px; color: var(--text-2); font-size: 13px; min-width: 0; }
.dcv-fh b { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dcv-fh .select { flex: 1; min-width: 0; width: auto; }
.dcv-search { margin: 0 10px 6px; width: calc(100% - 20px); }
.dcv-flist { flex: 1; overflow-y: auto; padding: 0 6px 8px; display: flex; flex-direction: column; gap: 1px; }
.dcv-fg { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; color: var(--text-3); padding: 10px 6px 4px; }
.dcv-field { display: flex; align-items: center; gap: 7px; height: 28px; padding: 0 8px; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--text); font-size: 12.5px; text-align: left; cursor: grab; min-width: 0; }
.dcv-field span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dcv-field .ico { color: var(--text-3); flex: none; }
.dcv-field:hover { background: var(--bg-3); }
.dcv-field.used { background: rgba(var(--accent-rgb), .1); }
.dcv-field.used .ico { color: var(--accent); }
.dcv-fhint { font-size: 11.5px; color: var(--text-3); padding: 8px 12px 12px; line-height: 1.4; border-top: 1px solid var(--line); }
.dcv-center { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 12px; gap: 10px; overflow: auto; background: var(--bg); }
.dcv-shelves { display: flex; flex-direction: column; gap: 6px; flex: none; }
.dcv-shelf { display: flex; align-items: flex-start; gap: 8px; }
.dcv-sl { width: 112px; flex: none; font-size: 12px; color: var(--text-2); padding-top: 7px; text-align: right; }
.dcv-zone { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 5px; min-height: 32px; padding: 3px 4px; border: 1px dashed var(--line-2); border-radius: 8px; transition: border-color .1s, background .1s; }
body.dcv-dragging .dcv-zone { border-color: rgba(var(--accent-rgb), .55); }
.dcv-zone.over { border-color: var(--accent); border-style: solid; background: rgba(var(--accent-rgb), .08); }
.dcv-add { display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; color: var(--text-3); font-size: 12px; }
.dcv-add:hover { background: var(--bg-3); color: var(--text); }
.dcv-pill { display: inline-flex; align-items: center; gap: 5px; height: 24px; max-width: 280px; padding: 0 3px 0 8px; border-radius: 12px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); font-size: 12.5px; }
.dcv-pill:hover { border-color: var(--line-3); background: var(--bg-3); }
.dcv-pill > .ico { color: var(--text-3); flex: none; }
.dcv-pill.m { background: rgba(var(--accent-rgb), .12); border-color: rgba(var(--accent-rgb), .35); }
.dcv-pill.m > .ico { color: var(--accent); }
.dcv-pill.f > .ico { color: var(--text-2); }
.dcv-pill.gone { border-color: var(--danger); }
.dcv-pill.gone > .ico { color: var(--danger); }
.dcv-pt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.dcv-pa { font-size: 11px; color: var(--text-2); background: var(--bg-4); border-radius: 8px; padding: 1px 6px; white-space: nowrap; }
.dcv-px { display: grid; place-items: center; width: 18px; height: 18px; border-radius: 9px; color: var(--text-3); cursor: pointer; flex: none; }
.dcv-px:hover { background: var(--bg-4); color: var(--text); }
.dcv-card { flex: 1; min-height: 320px; display: flex; flex-direction: column; background: var(--dc-surface); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px 10px; gap: 6px; }
.dcv-head { display: flex; align-items: flex-start; gap: 10px; }
.dcv-titles { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dcv-title { background: transparent; border: 1px solid transparent; border-radius: 6px; color: var(--text); font-size: 16px; font-weight: 600; padding: 3px 6px; margin-left: -7px; width: 100%; text-overflow: ellipsis; }
.dcv-title:hover { border-color: var(--line-2); }
.dcv-title:focus { border-color: var(--accent); background: var(--bg-2); outline: none; }
.dcv-title::placeholder { color: var(--text); opacity: .92; }
.dcv-sub { font-size: 12px; color: var(--text-3); line-height: 1.4; min-height: 17px; }
.dcv-stage { flex: 1; min-height: 220px; position: relative; display: flex; align-items: stretch; justify-content: stretch; overflow: hidden; }
.dcv-stage > .dc-chart { flex: 1; }
.dcv-notes { display: flex; flex-direction: column; gap: 3px; }
.dcv-note { display: flex; align-items: flex-start; gap: 6px; font-size: 11.5px; color: var(--text-3); line-height: 1.35; }
.dcv-note .ico { flex: none; margin-top: 1px; }
.dcv-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; color: var(--text-3); padding: 24px; }
.dcv-emptyt { font-size: 15px; font-weight: 600; color: var(--text); }
.dcv-chips { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; margin-top: 6px; max-width: 560px; }
.dcv-chip { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 12px; border-radius: 14px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text-2); font-size: 12.5px; }
.dcv-chip .ico { color: var(--accent); }
.dcv-chip:hover { border-color: var(--accent); color: var(--text); }
.dcv-tablewrap { flex: 1; overflow: auto; display: flex; flex-direction: column; gap: 6px; }
.dcv-table { border-collapse: collapse; font-size: 12.5px; width: max-content; min-width: 100%; }
.dcv-table th { position: sticky; top: 0; background: var(--bg-2); text-align: left; font-weight: 600; padding: 6px 10px; border-bottom: 1px solid var(--line-2); white-space: nowrap; }
.dcv-table td { padding: 5px 10px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.dcv-table td.dcv-n { text-align: right; font-variant-numeric: tabular-nums; }
.dcv-side { width: 264px; flex: none; border-left: 1px solid var(--line); background: var(--bg-1); overflow-y: auto; padding: 4px 12px 16px; display: flex; flex-direction: column; gap: 6px; }
@container dtw (max-width: 1100px) { .dcv-side { width: 230px; } .dcv-fields { width: 190px; } .dcv-sl { width: 92px; } }
.dcv-sh { font-size: 11.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--text-3); padding: 10px 0 2px; }
.dcv-types { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
.dcv-type { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; height: 54px; padding: 4px 2px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-2); color: var(--text-2); font-size: 11px; line-height: 1.15; text-align: center; }
.dcv-type span { max-width: 100%; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.1; }
.dcv-type:hover { border-color: var(--line-3); color: var(--text); }
.dcv-type.on { border-color: var(--accent); background: rgba(var(--accent-rgb), .12); color: var(--text); }
.dcv-type.on .ico { color: var(--accent); }
.dcv-type.rec::after { content: ''; position: absolute; top: 5px; right: 5px; width: 6px; height: 6px; border-radius: 3px; background: var(--accent); }
.dcv-opt { display: flex; flex-direction: column; gap: 4px; }
.dcv-ol { font-size: 12px; color: var(--text-2); }
.dcv-opt .select, .dcv-opt .input { width: 100%; }
.dcv-num { width: 100%; }
.dcv-desc { font-size: 12px; line-height: 1.45; color: var(--text-2); }

/* ---------- Dashboards ---------- */
.ddv { display: flex; min-height: 0; }
.ddv-left { width: 220px; flex: none; border-right: 1px solid var(--line); background: var(--bg-1); overflow-y: auto; padding: 0 6px 12px; display: flex; flex-direction: column; gap: 1px; }
.ddv-lh { display: flex; align-items: center; gap: 6px; padding: 10px 6px 6px; font-size: 11.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--text-3); }
.ddv-item { display: flex; align-items: center; gap: 7px; min-height: 30px; padding: 4px 8px; border: 0; border-radius: 6px; background: transparent; color: var(--text); font-size: 12.5px; text-align: left; cursor: pointer; }
.ddv-item > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ddv-item > .ico { color: var(--text-3); flex: none; }
.ddv-item:hover { background: var(--bg-3); }
.ddv-item .ddv-plus { opacity: 0; }
.ddv-item:hover .ddv-plus { opacity: 1; }
.ddv-item.used .ddv-used { color: var(--accent); }
.ddv-center { flex: 1; min-width: 0; display: flex; flex-direction: column; background: var(--bg); }
.ddv-center.present { background: var(--bg); }
.ddv-center.present .ddv-filters .btn:last-child, .ddv-center.present .ddv-filters .btn:nth-last-child(2) { display: none; }
.ddv-filters { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 8px 16px; border-bottom: 1px solid var(--line); background: var(--bg-1); flex: none; }
.ddv-chip { display: inline-flex; align-items: center; gap: 6px; height: 28px; max-width: 320px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text-2); font-size: 12.5px; }
.ddv-chip b { color: var(--text); font-weight: 600; white-space: nowrap; }
.ddv-chip .ico { color: var(--text-3); flex: none; }
.ddv-chip:hover { border-color: var(--line-3); }
.ddv-chip.on { border-color: rgba(var(--accent-rgb), .55); background: rgba(var(--accent-rgb), .1); }
.ddv-chip.on .ddv-ft { color: var(--text); }
.ddv-chip.sel { border-color: var(--accent); background: rgba(var(--accent-rgb), .16); color: var(--text); }
.ddv-chip.gone { opacity: .6; }
.ddv-ft { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ddv-scroll { flex: 1; overflow: auto; padding: 16px; }
.ddv-grid { position: relative; min-height: 100%; }
.ddv-grid.editing { background-image: linear-gradient(to right, rgba(var(--accent-rgb), .06) 1px, transparent 1px); background-size: calc((100% + 12px) / 12) 100%; }
.ddv-tile { position: absolute; display: flex; flex-direction: column; background: var(--dc-surface); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; transition: box-shadow .12s; }
.ddv-tile:hover { box-shadow: var(--shadow-sm); }
.ddv-tile.dragging { opacity: .85; z-index: 5; box-shadow: var(--shadow); transition: none; }
.ddv-th { display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 4px 0 12px; flex: none; }
.ddv-tt { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.ddv-th .btn { opacity: 0; }
.ddv-tile:hover .ddv-th .btn, .ddv-th .btn:focus-visible { opacity: 1; }
.ddv-tile.kpi .ddv-th { position: absolute; right: 0; top: 0; height: 30px; z-index: 2; }
.ddv-grid.editing .ddv-th { cursor: move; background: var(--bg-2); border-bottom: 1px solid var(--line); }
.ddv-tile .dcv-tablewrap { font-size: 12px; }
.ddv-grip { color: var(--text-3); flex: none; }
.ddv-tb { flex: 1; min-height: 0; padding: 0 8px 6px; display: flex; overflow: hidden; }
.ddv-tile.kpi .ddv-tb { padding: 6px 8px; }
.ddv-tb > .dc-chart { flex: 1; }
.ddv-resize { position: absolute; right: 0; bottom: 0; width: 18px; height: 18px; cursor: nwse-resize; background: linear-gradient(135deg, transparent 50%, var(--line-3) 50%, var(--line-3) 60%, transparent 60%, transparent 70%, var(--line-3) 70%, var(--line-3) 80%, transparent 80%); }
.ddv-ghost { position: absolute; border: 2px dashed var(--accent); border-radius: 12px; background: rgba(var(--accent-rgb), .06); pointer-events: none; z-index: 1; }
.ddv-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; min-height: 320px; text-align: center; color: var(--text-3); }

/* ---------- SQL ---------- */
.dsv { display: flex; min-height: 0; }
.dsv-left { width: 230px; flex: none; border-right: 1px solid var(--line); background: var(--bg-1); overflow-y: auto; padding: 0 6px 6px; display: flex; flex-direction: column; gap: 2px; }
.dsv-t summary { display: flex; align-items: center; gap: 7px; padding: 5px 6px; border-radius: 6px; cursor: pointer; font-size: 12.5px; list-style: none; }
.dsv-t summary::-webkit-details-marker { display: none; }
.dsv-t summary:hover { background: var(--bg-3); }
.dsv-t summary b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsv-t summary .dim { font-size: 11px; color: var(--text-3); font-variant-numeric: tabular-nums; flex: none; }
.dsv-c { display: flex; align-items: center; gap: 6px; width: 100%; height: 26px; padding: 0 8px 0 24px; border: 0; border-radius: 5px; background: transparent; color: var(--text-2); font-size: 12px; text-align: left; }
.dsv-c span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsv-c .ico { color: var(--text-3); flex: none; }
.dsv-c:hover { background: var(--bg-3); color: var(--text); }
.dsv-center { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.dsv-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--line); flex: none; }
.dsv-ed { flex: none; height: 190px; min-height: 90px; resize: vertical; border: 0; border-bottom: 1px solid var(--line); background: var(--bg-1); color: var(--text); font-family: var(--mono); font-size: 13px; line-height: 1.55; padding: 12px 14px; outline: none; tab-size: 2; }
.dsv-ed:focus { background: var(--bg-2); }
.dsv-status { display: flex; align-items: flex-start; gap: 6px; padding: 6px 12px; font-size: 12px; color: var(--text-3); flex: none; min-height: 30px; border-bottom: 1px solid var(--line); }
.dsv-status:empty { display: none; }
.dsv-status .ico { flex: none; margin-top: 1px; }
.dsv-status.ok .ico { color: var(--ok); }
.dsv-status.bad { color: var(--danger); background: color-mix(in srgb, var(--danger) 8%, transparent); }
.dsv-out { flex: 1; min-height: 0; position: relative; }

/* ---------- Insights ---------- */
@media (max-width: 760px) and (min-height: 501px) { .dti:not([hidden]) { position: absolute; inset: 0; width: auto !important; z-index: 45; border-left: 0; } }
.dti { width: 320px; flex: none; border-left: 1px solid var(--line); background: var(--bg-1); overflow-y: auto; padding: 0 12px 16px; display: flex; flex-direction: column; gap: 8px; }
.dti[hidden] { display: none; }
.dti-h { display: flex; align-items: center; gap: 7px; padding: 10px 0 2px; position: sticky; top: 0; background: var(--bg-1); z-index: 1; }
.dti-h .ico { color: var(--accent); }
.dti-sub { font-size: 12px; color: var(--text-3); line-height: 1.4; }
.dti-none { font-size: 12.5px; color: var(--text-3); line-height: 1.45; padding: 6px 0; }
.dti-card { background: var(--bg-2); border: 1px solid var(--line); border-radius: 10px; padding: 10px 11px; display: flex; flex-direction: column; gap: 6px; }
.dti-ch { display: flex; align-items: flex-start; gap: 7px; font-size: 13px; line-height: 1.35; }
.dti-ch .ico { color: var(--accent); flex: none; margin-top: 2px; }
.dti-x { font-size: 12px; line-height: 1.45; color: var(--text-2); }
.dti-pv { height: 120px; display: flex; border-radius: 6px; overflow: hidden; }
.dti-pv:empty { background: var(--bg-3); }
.dti-pv > .dc-chart { flex: 1; }
.dti-acts { display: flex; flex-wrap: wrap; gap: 4px; }
.dti-sec { display: flex; align-items: center; gap: 8px; margin-top: 10px; padding-top: 12px; border-top: 1px solid var(--line); font-size: 12.5px; font-weight: 600; color: var(--text-2); }
.dti-sec .select { flex: 1; min-width: 0; }
.dti-drivers { display: flex; flex-direction: column; gap: 4px; }
.dti-d { display: flex; flex-direction: column; gap: 4px; text-align: left; padding: 8px 9px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-2); color: var(--text); }
.dti-d:hover { border-color: var(--line-3); }
.dti-dh { display: flex; align-items: baseline; gap: 8px; font-size: 12.5px; }
.dti-dh b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dti-dw { font-size: 11px; color: var(--text-3); }
.dti-meter { height: 5px; border-radius: 3px; background: var(--bg-4); overflow: hidden; }
.dti-meter i { display: block; height: 100%; border-radius: 3px; background: rgb(var(--accent-rgb)); }
`;
