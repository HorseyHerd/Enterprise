// Styles for Enterprise Plan. Colors come from the theme tokens, so light and dark both work.
export const CSS = `
.plan { display: flex; flex-direction: column; height: 100%; min-height: 0; position: relative; }

/* ---------- Start screen ---------- */
.pst { flex: 1; overflow-y: auto; min-height: 0; }
.pst-in { max-width: 1100px; margin: 0 auto; padding: 36px 32px 64px; display: flex; flex-direction: column; gap: 18px; }
.pst-hero { display: flex; align-items: center; gap: 16px; }
.pst-logo { width: 52px; height: 52px; border-radius: 14px; background: #34c38f; color: #fff; display: grid; place-items: center; flex: none; box-shadow: 0 6px 18px rgba(52, 195, 143, .25); }
.pst-hero h1 { font-size: 26px; font-weight: 700; margin: 0; letter-spacing: -.01em; }
.pst-hero p { margin: 2px 0 0; color: var(--text-2); }
.pst-goal { display: flex; align-items: center; gap: 10px; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 12px; padding: 7px 7px 7px 14px; color: var(--text-3); transition: border-color .12s, box-shadow .12s; }
.pst-goal:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(var(--accent-rgb), .18); }
.pst-goal-in { flex: 1; background: transparent; border: 0; outline: none; font-size: 15px; height: 36px; color: var(--text); }
.pst-goalhint { font-size: 12px; color: var(--text-3); margin-top: -10px; padding-left: 4px; }
.pst-sec { display: flex; flex-direction: column; gap: 10px; margin-top: 6px; }
.pst-sech { display: flex; align-items: center; gap: 10px; min-height: 28px; }
.pst-sech h2 { font-size: 15px; font-weight: 600; margin: 0; color: var(--text-2); }
.pst-plans { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 10px; }
.pst-plan { display: flex; align-items: center; gap: 12px; padding: 12px; background: var(--bg-2); border: 1px solid var(--line); border-radius: 10px; text-align: left; transition: border-color .1s, transform .1s; }
.pst-plan:hover { border-color: var(--line-3); transform: translateY(-1px); }
.pst-plan-ic { width: 38px; height: 38px; border-radius: 9px; display: grid; place-items: center; color: #fff; flex: none; }
.pst-plan-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.pst-plan-main b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13.5px; }
.pst-plan-main .pw-prog { width: 100%; }
.pst-plan-main .dim { font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pst-tpls { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
.pst-tpl { display: flex; flex-direction: column; text-align: left; padding: 0; background: var(--bg-2); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; transition: border-color .1s, transform .1s; }
.pst-tpl:hover { border-color: var(--line-3); transform: translateY(-1px); }
.pst-tpl-top { height: 86px; display: flex; align-items: flex-end; justify-content: space-between; padding: 12px; color: var(--c); background: linear-gradient(135deg, color-mix(in srgb, var(--c) 30%, transparent), color-mix(in srgb, var(--c) 7%, transparent)); }
.pst-mini { display: flex; gap: 3px; align-items: flex-end; }
.pst-mini i { width: 10px; border-radius: 3px; opacity: .85; display: block; }
.pst-tpl-name { padding: 10px 12px 0; font-size: 13.5px; }
.pst-tpl-desc { padding: 2px 12px 12px; font-size: 12px; color: var(--text-3); line-height: 1.35; }

/* ---------- Workspace ---------- */
.pw { flex: 1; display: flex; flex-direction: column; min-height: 0; position: relative; container: pw / inline-size; }
.pw-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); flex: none; overflow-x: auto; scrollbar-width: none; }
.pw-bar::-webkit-scrollbar { display: none; }
.pw-icon { width: 28px; height: 28px; border-radius: 7px; border: 0; color: #fff; display: grid; place-items: center; flex: none; padding: 0; }
.pw-icon:hover { filter: brightness(1.1); }
.pw-title { background: transparent; border: 1px solid transparent; color: var(--text); font-weight: 600; font-size: 13.5px; padding: 4px 8px; border-radius: 6px; flex: 0 1 220px; width: 220px; min-width: 80px; text-overflow: ellipsis; }
.pw-title:hover { border-color: var(--line-2); }
.pw-title:focus { border-color: var(--accent); background: var(--bg-2); outline: none; }
.pw-views { flex: none; }
.pw-search { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; border-radius: 6px; background: var(--bg-3); border: 1px solid var(--line); color: var(--text-3); width: 190px; flex: 0 1 190px; min-width: 90px; }
.pw-search:focus-within { border-color: var(--accent); }
.pw-search-in { flex: 1; border: 0; background: none; outline: none; height: 26px; font-size: 12.5px; color: var(--text); min-width: 0; }
.pw-badge { background: var(--accent); color: var(--text-inv); font-size: 10.5px; font-weight: 700; min-width: 16px; height: 16px; line-height: 16px; border-radius: 8px; padding: 0 4px; text-align: center; }
@container pw (max-width: 1320px) { .pw-views button > span { display: none; } .pw-views button { padding: 0 8px; } }
@container pw (max-width: 1080px) { .pw-lbl > span:not(.pw-badge) { display: none; } .pw-lbl { padding: 0 8px; } }
@container pw (max-width: 860px) { .pw-lbl2 > span { display: none; } .pw-lbl2 { padding: 0 8px; } .pw-title { flex-basis: 140px; } }
.pw-sum { display: flex; align-items: center; gap: 10px; padding: 0 14px; height: 36px; border-bottom: 1px solid var(--line); flex: none; font-size: 12px; color: var(--text-2); white-space: nowrap; overflow: hidden; }
.pw-prog { width: 110px; height: 6px; border-radius: 3px; background: var(--bg-4); overflow: hidden; flex: none; }
.pw-prog > span { display: block; height: 100%; background: var(--ok); border-radius: 3px; transition: width .25s; }
.pw-sumtext { flex: none; }
.pw-chip { display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 9px; border-radius: 11px; border: 1px solid var(--line-2); background: transparent; color: var(--text-2); font-size: 12px; flex: none; }
.pw-chip:hover { border-color: var(--line-3); color: var(--text); }
.pw-chip.over { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 40%, transparent); }
.pw-chip.today { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 40%, transparent); }
.pw-chip.wait { color: var(--info); border-color: color-mix(in srgb, var(--info) 40%, transparent); }
.pw-filtered { display: inline-flex; align-items: center; gap: 6px; color: var(--text-2); }
.pw-filtered button { border: 0; background: none; color: var(--accent); padding: 0 2px; text-decoration: underline; font-size: 12px; }
.pw-main { flex: 1; display: flex; min-height: 0; position: relative; }
.pw-view { flex: 1; min-width: 0; display: flex; flex-direction: column; min-height: 0; }
.pw-bulk { position: absolute; bottom: 18px; left: 50%; transform: translateX(-50%); display: none; align-items: center; gap: 6px; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 12px; padding: 6px 6px 6px 14px; box-shadow: var(--shadow); z-index: 20; white-space: nowrap; max-width: calc(100% - 24px); overflow-x: auto; }
.pw-bulk.show { display: flex; animation: pop .12s ease-out; }
.pw-bulk > b { margin-right: 6px; font-size: 12.5px; }
.dim.pw-sumtext { color: var(--text-3); }

/* ---------- Shared bits ---------- */
.pav { display: inline-grid; place-items: center; border-radius: 50%; color: #fff; font-weight: 600; flex: none; letter-spacing: -.02em; line-height: 1; text-transform: uppercase; }
.pav.none { background: var(--bg-4); color: var(--text-3); }
.pdue { display: inline-flex; align-items: center; gap: 4px; padding: 0 6px; border-radius: 5px; background: var(--bg-3); color: var(--text-2); font-size: 11.5px; white-space: nowrap; line-height: 19px; }
.pdue.over { background: color-mix(in srgb, var(--danger) 16%, transparent); color: var(--danger); }
.pdue.today { background: color-mix(in srgb, var(--warn) 18%, transparent); color: var(--warn); }
.pdue.soon { color: var(--text); }
.pdue.done { color: var(--text-3); }
.pmeta { display: inline-flex; align-items: center; gap: 3px; color: var(--text-3); font-size: 11.5px; flex: none; }
.pmeta.full { color: var(--ok); }
.pmeta.wait { color: var(--info); }
.pflag { display: inline-flex; flex: none; }
.pl-pills { display: flex; gap: 4px; flex-wrap: wrap; min-width: 0; }
.pl-pill { display: inline-flex; align-items: center; gap: 3px; height: 18px; padding: 0 7px; border-radius: 9px; font-size: 11px; font-weight: 500; background: color-mix(in srgb, var(--c) 22%, transparent); color: color-mix(in srgb, var(--c) 72%, var(--text)); white-space: nowrap; max-width: 140px; overflow: hidden; text-overflow: ellipsis; }
.pl-pill.more { --c: #8a94a6; }
.pl-pill button { border: 0; background: none; padding: 0; color: inherit; display: inline-grid; opacity: .7; }
.pl-pill button:hover { opacity: 1; }
.p-check { flex: none; border-radius: 50%; border: 1.5px solid var(--line-3); background: transparent; display: grid; place-items: center; padding: 0; color: #0b0c0f; transition: background .1s, border-color .1s; }
.p-check:hover { border-color: var(--ok); background: color-mix(in srgb, var(--ok) 14%, transparent); }
.p-check.on { background: var(--ok); border-color: var(--ok); }
.pq-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.pq-chip { display: inline-flex; align-items: center; gap: 4px; height: 20px; padding: 0 7px; border-radius: 10px; border: 0; background: rgba(var(--accent-rgb), .16); color: var(--text); font-size: 11px; }
.pq-chip:hover { background: color-mix(in srgb, var(--danger) 18%, transparent); }
.pq-chip:hover span { text-decoration: line-through; }
.pb-chips:empty { display: none; }
.pb-tip { font-size: 11px; color: var(--text-3); margin-left: auto; }

/* ---------- Board ---------- */
.pb { flex: 1; overflow: auto; min-height: 0; outline: none; padding: 0 14px 80px; }
.pb-grid { display: grid; column-gap: 12px; align-items: start; min-width: max-content; }
.pb-head { position: sticky; top: 0; z-index: 3; display: flex; align-items: center; gap: 7px; height: 46px; padding: 0 4px 0 6px; background: var(--bg); font-weight: 600; font-size: 13px; }
.pb-head.add { padding: 0; }
.pb-head.over .pb-count { color: var(--warn); background: color-mix(in srgb, var(--warn) 16%, transparent); }
.pb-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; display: inline-block; }
.pb-col-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: default; }
.pb-colin { font-weight: 600; background: var(--bg-2); border: 1px solid var(--accent); border-radius: 5px; padding: 2px 6px; width: 150px; outline: none; }
.pb-done-tag { display: inline-grid; place-items: center; width: 16px; height: 16px; border-radius: 50%; background: color-mix(in srgb, var(--ok) 20%, transparent); color: var(--ok); flex: none; }
.pb-count { font-size: 11.5px; color: var(--text-3); font-weight: 500; background: var(--bg-3); padding: 0 6px; border-radius: 9px; line-height: 18px; flex: none; }
.pb-hbtn { width: 26px; height: 26px; border: 0; background: none; border-radius: 6px; color: var(--text-3); display: grid; place-items: center; padding: 0; flex: none; }
.pb-hbtn:hover { background: var(--bg-3); color: var(--text); }
.pb-addcol { width: 100%; height: 32px; border: 1px dashed var(--line-2); border-radius: 8px; background: none; color: var(--text-3); display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 12.5px; }
.pb-addcol:hover { color: var(--text); border-color: var(--line-3); }
.pb-lane { display: flex; align-items: center; gap: 8px; padding: 14px 4px 8px; font-size: 13px; border-top: 1px solid var(--line); margin-top: 8px; }
.pb-lane:first-of-type { margin-top: 0; }
.pb-cell { display: flex; flex-direction: column; gap: 8px; min-height: 64px; padding: 8px; background: var(--bg-1); border-radius: 10px; border: 1px solid var(--line); margin-bottom: 4px; }
.pb-card { background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 9px; padding: 9px 10px; display: flex; flex-direction: column; gap: 7px; cursor: grab; box-shadow: 0 1px 2px rgba(0, 0, 0, .14); outline: none; transition: border-color .1s, box-shadow .1s; }
.pb-card:hover { border-color: var(--line-3); }
.pb-card.sel { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.pb-card.done .pb-card-text { color: var(--text-3); text-decoration: line-through; }
.pb-card.dragging { opacity: .3; }
.pb-card-title { display: flex; gap: 8px; align-items: flex-start; }
.pb-card-title .p-check { margin-top: 1px; }
.pb-card-text { flex: 1; line-height: 1.38; word-break: break-word; font-size: 13px; }
.pb-card-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11.5px; color: var(--text-3); }
.pb-ghost { position: fixed; z-index: 2000; pointer-events: none; transform: rotate(2deg); box-shadow: var(--shadow); opacity: .96; margin: 0; }
.pb-ghost-n { position: absolute; top: -8px; right: -8px; background: var(--accent); color: var(--text-inv); font-size: 11px; font-weight: 700; min-width: 20px; height: 20px; border-radius: 10px; display: grid; place-items: center; padding: 0 5px; }
body.pb-dragging, body.pb-dragging * { cursor: grabbing !important; }
.pb-ph { border: 2px dashed var(--line-3); border-radius: 9px; background: var(--bg-3); flex: none; }
.pb-add { display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 8px; border: 0; background: none; color: var(--text-3); border-radius: 7px; font-size: 12.5px; }
.pb-add:hover { background: var(--bg-3); color: var(--text); }
.pb-more { border: 0; background: none; color: var(--text-3); font-size: 12px; text-decoration: underline; padding: 2px; align-self: flex-start; }
.pb-more:hover { color: var(--text); }
.pb-addbox { background: var(--bg-2); border: 1px solid var(--accent); border-radius: 9px; padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.pb-addbox textarea { width: 100%; resize: none; border: 0; background: transparent; outline: none; font-size: 13px; line-height: 1.4; }
.pb-addbtns { display: flex; align-items: center; gap: 6px; }

/* ---------- List ---------- */
.pli { flex: 1; overflow: auto; min-height: 0; outline: none; padding-bottom: 80px; }
.pli-row, .pli-group, .pli-add, .pli-addrow, .pli-drop { min-width: var(--pli-min, 1150px); }
.pli-row { display: grid; align-items: center; min-height: 38px; border-bottom: 1px solid var(--line); padding: 0 8px; }
.pli-head { position: sticky; top: 0; z-index: 3; background: var(--bg-1); min-height: 34px; }
.pli-th { border: 0; background: none; color: var(--text-3); font-weight: 600; display: flex; align-items: center; gap: 3px; padding: 0 8px; height: 34px; text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; }
.pli-th:hover:not(:disabled), .pli-th.on { color: var(--text); }
.pli-th:disabled { cursor: default; opacity: 1; }
.pli-row[data-id]:hover { background: var(--bg-1); }
.pli-row.sel, .pli-row.sel:hover { background: rgba(var(--accent-rgb), .13); }
.pli-row.done .pli-text { color: var(--text-3); text-decoration: line-through; }
.pli-row.dragging { opacity: .3; }
.pli-c { display: flex; align-items: center; gap: 6px; padding: 0 6px; min-width: 0; overflow: hidden; }
.pli-c:first-child { padding: 0; gap: 2px; }
.pli-grip { color: var(--text-3); cursor: grab; display: grid; opacity: 0; }
.pli-row:hover .pli-grip { opacity: 1; }
.pli-title { gap: 7px; }
.pli-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: default; }
.pli-rename { flex: 1; height: 26px; border: 1px solid var(--accent); border-radius: 5px; background: var(--bg-2); padding: 0 6px; outline: none; }
.pli-pill, .pli-who, .pli-date, .pli-pri, .pli-labels, .pli-more { border: 1px solid transparent; background: none; border-radius: 6px; height: 28px; padding: 0 6px; display: flex; align-items: center; gap: 6px; color: var(--text-2); max-width: 100%; overflow: hidden; white-space: nowrap; font-size: 12.5px; }
.pli-who:hover, .pli-date:hover, .pli-pri:hover, .pli-labels:hover, .pli-more:hover { border-color: var(--line-2); background: var(--bg-2); }
.pli-who > span:last-child { overflow: hidden; text-overflow: ellipsis; }
.pli-labels .pl-pills { flex-wrap: nowrap; overflow: hidden; }
.pli-pill { padding: 0 9px; height: 22px; border-radius: 11px; background: color-mix(in srgb, var(--c) 20%, transparent); color: color-mix(in srgb, var(--c) 70%, var(--text)); font-size: 12px; font-weight: 500; text-overflow: ellipsis; display: block; line-height: 20px; }
.pli-pill:hover { background: color-mix(in srgb, var(--c) 32%, transparent); }
.pli-more { width: 28px; justify-content: center; padding: 0; opacity: 0; }
.pli-row:hover .pli-more, .pli-row.sel .pli-more { opacity: 1; }
.pli-group { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 10px; cursor: pointer; font-size: 13px; border-bottom: 1px solid var(--line); background: var(--bg); position: sticky; top: 34px; z-index: 2; }
.pli-group:hover { background: var(--bg-1); }
.pli-group > svg { color: var(--text-3); }
.pli-gnote { font-size: 11.5px; color: var(--text-3); }
.pli-add { display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 0 0 44px; border: 0; background: none; color: var(--text-3); width: 100%; text-align: left; border-bottom: 1px solid var(--line); font-size: 12.5px; }
.pli-add:hover { color: var(--text); background: var(--bg-1); }
.pli-addrow { display: flex; align-items: flex-start; gap: 8px; padding: 6px 10px 6px 44px; border-bottom: 1px solid var(--line); color: var(--text-3); background: var(--bg-1); }
.pli-addrow > svg { margin-top: 8px; flex: none; }
.pli-addwrap { flex: 1; display: flex; flex-direction: column; gap: 5px; }
.pli-addwrap input { height: 30px; border: 1px solid var(--accent); border-radius: 6px; background: var(--bg-2); padding: 0 8px; outline: none; max-width: 560px; }
.pli-empty { padding: 48px 20px; text-align: center; color: var(--text-3); }
.pli-drop { height: 2px; background: var(--accent); margin: -1px 0; position: relative; z-index: 4; }
.pli-ghost { position: fixed; z-index: 2000; pointer-events: none; background: var(--bg-2); box-shadow: var(--shadow); opacity: .95; border-radius: 6px; min-width: 0 !important; }

/* ---------- Timeline ---------- */
.pt { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.pt-top, .pc-top { display: flex; align-items: center; gap: 10px; padding: 6px 12px; border-bottom: 1px solid var(--line); flex: none; overflow-x: auto; scrollbar-width: none; white-space: nowrap; }
.pt-range { color: var(--text-3); font-size: 12px; }
.pt-top .toggle { font-size: 12.5px; color: var(--text-2); }
.pt-scroll { flex: 1; overflow: auto; min-height: 0; outline: none; position: relative; }
.pt-inner { position: relative; min-height: 100%; }
.pt-head { position: sticky; top: 0; z-index: 8; display: flex; height: 46px; background: var(--bg-1); border-bottom: 1px solid var(--line); }
.pt-corner { position: sticky; left: 0; z-index: 9; width: 290px; flex: none; display: flex; align-items: flex-end; gap: 8px; padding: 0 12px 7px; background: var(--bg-1); border-right: 1px solid var(--line); font-size: 12px; }
.pt-scale { position: relative; flex: none; height: 46px; overflow: hidden; }
.pt-lab { position: absolute; overflow: hidden; white-space: nowrap; font-size: 11.5px; color: var(--text-3); border-left: 1px solid var(--line); }
.pt-lab > span { padding: 0 6px; }
.pt-lab.r1 { top: 0; height: 22px; line-height: 22px; font-weight: 600; color: var(--text-2); }
.pt-lab.r2 { top: 22px; height: 24px; line-height: 24px; border-top: 1px solid var(--line); }
.pt-lab.now { color: var(--accent); font-weight: 700; }
.pt-lab.we { opacity: .65; }
.pt-body { display: flex; position: relative; }
@media (max-width: 760px) { .pt-corner, .pt-names { width: 150px !important; } }
.pt-names { position: sticky; left: 0; z-index: 6; width: 290px; flex: none; background: var(--bg); border-right: 1px solid var(--line); }
.pt-nrow { height: 36px; display: flex; align-items: center; gap: 8px; padding: 0 10px 0 12px; border-bottom: 1px solid var(--line); font-size: 12.5px; cursor: default; }
.pt-nrow[data-id]:hover { background: var(--bg-1); }
.pt-nrow.sel, .pt-nrow.sel:hover { background: rgba(var(--accent-rgb), .14); }
.pt-nrow.done .pt-ntitle { color: var(--text-3); text-decoration: line-through; }
.pt-nrow.crit .pt-ntitle { color: #ff7b72; }
.pt-nrow.link-target { background: rgba(var(--accent-rgb), .22); }
.pt-ntitle { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pt-nms { color: var(--text-3); display: grid; flex: none; }
.pt-ngroup { background: var(--bg-1); gap: 8px; }
.pt-nsub { color: var(--text-3); font-size: 11.5px; background: var(--bg-1); gap: 6px; }
.pt-nsub > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pt-nadd { border-bottom: 0; }
.pt-nadd button { border: 0; background: none; color: var(--text-3); display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 6px; font-size: 12.5px; }
.pt-nadd button:hover { color: var(--text); background: var(--bg-2); }
.pt-chart { position: relative; flex: none; background-image: repeating-linear-gradient(to bottom, transparent 0 35px, var(--line) 35px 36px); cursor: default; }
.pt-we { position: absolute; top: 0; bottom: 0; background: rgba(127, 127, 127, .07); pointer-events: none; }
.pt-mline { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--line); pointer-events: none; }
.pt-grow { position: absolute; left: 0; right: 0; height: 35px; background: var(--bg-1); pointer-events: none; }
.pt-grow.add { background: transparent; }
.pt-selrow { position: absolute; left: 0; right: 0; height: 35px; background: rgba(var(--accent-rgb), .08); pointer-events: none; }
.pt-today { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--accent); opacity: .85; pointer-events: none; z-index: 2; }
.pt-nowmark { position: absolute; bottom: 0; width: 8px; height: 8px; margin-left: -4px; background: var(--accent); border-radius: 50%; transform: translateY(50%); z-index: 1; }
.pt-links { position: absolute; left: 0; top: 0; pointer-events: none; z-index: 3; overflow: visible; color: var(--text-3); }
.pt-links marker path { fill: var(--text-3); }
.pt-links #pt-arrow-bad path, .pt-links #pt-arrow-crit path { fill: #ff7b72; }
.pt-links #pt-arrow-sel path { fill: var(--accent); }
.pt-link .hit { fill: none; stroke: transparent; stroke-width: 12; pointer-events: stroke; cursor: pointer; }
.pt-link .ln { fill: none; stroke: currentColor; stroke-width: 1.5; }
.pt-link:hover { color: var(--text-2); }
.pt-link.crit { color: #ff7b72; }
.pt-link.crit .ln { stroke-width: 2; }
.pt-link.bad { color: #ff7b72; }
.pt-link.bad .ln { stroke-dasharray: 4 3; }
.pt-link.sel { color: var(--accent); }
.pt-link.sel .ln { stroke-width: 2.5; }
.pt-temp { fill: none; stroke: var(--accent); stroke-width: 2; stroke-dasharray: 5 4; }
.pt-bar { position: absolute; height: 22px; border-radius: 6px; background: color-mix(in srgb, var(--c) 30%, var(--bg-2)); border: 1px solid color-mix(in srgb, var(--c) 75%, transparent); color: var(--text); font-size: 11.5px; display: flex; align-items: center; cursor: grab; z-index: 4; box-shadow: 0 1px 2px rgba(0, 0, 0, .2); }
.pt-prog { position: absolute; left: 0; top: 0; bottom: 0; background: color-mix(in srgb, var(--c) 58%, transparent); border-radius: 5px 0 0 5px; pointer-events: none; }
.pt-bar-text { position: relative; padding: 0 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; font-weight: 500; }
.pt-bar-out { position: absolute; left: calc(100% + 20px); top: 50%; transform: translateY(-50%); white-space: nowrap; color: var(--text-2); font-size: 12px; pointer-events: none; }
.pt-bar.done, .pt-ms.done { opacity: .55; }
.pt-bar.crit { border-color: #ff7b72; box-shadow: 0 0 0 1px #ff7b72; }
.pt-bar.sel { box-shadow: 0 0 0 2px var(--accent); }
.pt-bar.dragging { cursor: grabbing; opacity: .85; z-index: 5; }
.pt-bar.ghost { pointer-events: none; opacity: .6; border-style: dashed; }
.pt-bar.link-target, .pt-ms.link-target .pt-ms-d { box-shadow: 0 0 0 3px var(--accent); }
.pt-h { position: absolute; top: -1px; bottom: -1px; width: 8px; cursor: ew-resize; z-index: 1; }
.pt-h.l { left: -3px; } .pt-h.r { right: -3px; }
.pt-dot { position: absolute; right: -15px; top: 50%; width: 10px; height: 10px; margin-top: -5px; border-radius: 50%; background: var(--bg-2); border: 2px solid var(--c); cursor: crosshair; opacity: 0; transition: opacity .1s; z-index: 2; }
.pt-bar:hover .pt-dot, .pt-ms:hover .pt-dot, .pt-bar.sel .pt-dot, .pt-ms.sel .pt-dot { opacity: 1; }
.pt-ms { position: absolute; width: 20px; height: 20px; z-index: 4; cursor: grab; display: grid; place-items: center; }
.pt-ms-d { width: 14px; height: 14px; transform: rotate(45deg); background: var(--c); border-radius: 2px; box-shadow: 0 1px 2px rgba(0, 0, 0, .3); }
.pt-ms.sel .pt-ms-d { box-shadow: 0 0 0 2px var(--accent); }
.pt-ms.crit .pt-ms-d { box-shadow: 0 0 0 2px #ff7b72; }
.pt-ms .pt-bar-out { left: calc(100% + 14px); }
.pt-ms .pt-dot { right: -12px; }
.pt-tip { position: fixed; z-index: 3000; background: rgba(20, 22, 28, .94); color: #fff; font-size: 12px; padding: 5px 9px; border-radius: 7px; pointer-events: none; white-space: nowrap; box-shadow: var(--shadow-sm); }

/* ---------- Calendar ---------- */
.pc { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.pc-top { gap: 6px; }
.pc-title { margin: 0 0 0 8px; font-size: 15px; font-weight: 600; }
.pc-wrap { flex: 1; display: flex; min-height: 0; }
.pc-grid { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow: auto; outline: none; }
.pc-dows { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); flex: none; height: 30px; border-bottom: 1px solid var(--line); position: sticky; top: 0; background: var(--bg); z-index: 3; min-width: 560px; }
.pc-dows > div { font-size: 11px; color: var(--text-3); font-weight: 600; text-transform: uppercase; letter-spacing: .05em; padding: 8px 8px 0; }
.pc-weeks { flex: 1; display: flex; flex-direction: column; min-width: 560px; }
.pc-week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); position: relative; border-bottom: 1px solid var(--line); flex: 1; }
.pc-day { border-right: 1px solid var(--line); position: relative; z-index: 0; padding: 4px 4px 0 8px; display: flex; align-items: flex-start; justify-content: space-between; min-width: 0; }
.pc-day:nth-child(7) { border-right: 0; }
.pc-day.we { background: rgba(127, 127, 127, .035); }
.pc-day.out { background: rgba(127, 127, 127, .05); }
.pc-day.out .pc-num { color: var(--text-3); opacity: .7; }
.pc-day.today .pc-num { background: var(--accent); color: var(--text-inv); border-radius: 10px; padding: 0 7px; font-weight: 700; margin-left: -4px; }
.pc-day.drop { background: rgba(var(--accent-rgb), .14); box-shadow: inset 0 0 0 2px rgba(var(--accent-rgb), .6); }
.pc-num { font-size: 12px; font-weight: 500; line-height: 18px; color: var(--text-2); }
.pc-dayadd { width: 20px; height: 20px; border: 0; border-radius: 5px; background: none; color: var(--text-3); display: grid; place-items: center; opacity: 0; padding: 0; }
.pc-day:hover .pc-dayadd { opacity: 1; }
.pc-dayadd:hover { background: var(--bg-3); color: var(--text); }
.pc-ev { z-index: 1; margin: 1px 4px; height: 20px; display: flex; align-items: center; gap: 5px; padding: 0 6px; border-radius: 5px; font-size: 12px; overflow: hidden; white-space: nowrap; cursor: pointer; min-width: 0; align-self: center; }
.pc-ev.multi { background: color-mix(in srgb, var(--c) 28%, var(--bg-2)); border-left: 3px solid var(--c); }
.pc-ev.multi.l { border-top-left-radius: 0; border-bottom-left-radius: 0; margin-left: 0; border-left: 0; padding-left: 9px; }
.pc-ev.multi.r { border-top-right-radius: 0; border-bottom-right-radius: 0; margin-right: 0; }
.pc-ev.single:hover { background: var(--bg-3); }
.pc-ev.sel { box-shadow: 0 0 0 2px var(--accent); }
.pc-ev.single.sel { background: var(--bg-3); }
.pc-ev.done .pc-ev-text { text-decoration: line-through; color: var(--text-3); }
.pc-ev.big { height: 26px; font-size: 12.5px; }
.pc-ev.dragging { opacity: .35; }
.pc-ev > svg { flex: none; color: var(--c); }
.pc-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--c); flex: none; }
.pc-dot.on { opacity: .45; }
.pc-time { color: var(--text-3); font-size: 11px; flex: none; }
.pc-ev-text { overflow: hidden; text-overflow: ellipsis; flex: 1; min-width: 0; }
.pc-more { z-index: 1; margin: 0 4px; align-self: start; justify-self: start; border: 0; background: none; color: var(--text-3); font-size: 11.5px; padding: 1px 4px; border-radius: 4px; }
.pc-more:hover { color: var(--text); background: var(--bg-3); }
.pc-ghost { position: fixed; z-index: 2000; pointer-events: none; box-shadow: var(--shadow); opacity: .95; background: var(--bg-2); margin: 0; }
.pc-tray { width: 270px; flex: none; border-left: 1px solid var(--line); background: var(--bg-1); display: flex; flex-direction: column; min-height: 0; }
.pc-tray-head { display: flex; align-items: center; gap: 7px; padding: 12px 12px 2px; }
.pc-tray-tip { font-size: 11.5px; color: var(--text-3); padding: 0 12px 8px; }
.pc-tray-list { flex: 1; overflow: auto; padding: 4px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
.pc-tray-empty { color: var(--text-3); font-size: 12px; padding: 16px 0; text-align: center; }
.pc-quick { display: flex; flex-direction: column; gap: 8px; }
.pc-quick input { height: 32px; border: 1px solid var(--line-2); border-radius: 7px; background: var(--bg-1); padding: 0 10px; outline: none; }
.pc-quick input:focus { border-color: var(--accent); }
.pc-quick .pb-tip { margin-left: 0; }
.pc-quick-date { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 12.5px; color: var(--text-2); }
.pc-daypop { display: flex; flex-direction: column; gap: 8px; max-height: 60vh; overflow: auto; }

/* ---------- Task details panel ---------- */
.pp { width: 0; flex: none; overflow: hidden; border-left: 1px solid transparent; background: var(--bg-1); display: flex; flex-direction: column; min-height: 0; outline: none; }
.pp.open { width: 400px; border-left-color: var(--line); animation: pp-in .14s ease-out; }
@media (max-width: 760px) and (min-height: 501px) { .pp.open { position: absolute; inset: 0; width: auto; z-index: 45; border-left: 0; } .pp.open > * { width: auto; } }
@keyframes pp-in { from { opacity: 0; transform: translateX(16px); } to { opacity: 1; transform: none; } }
.pp > * { width: 400px; max-width: 100%; }
@container pw (max-width: 1040px) { .pp.open { position: absolute; right: 0; top: 0; bottom: 0; z-index: 30; box-shadow: var(--shadow); width: min(400px, 100%); } }
.pp-head { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid var(--line); flex: none; }
.pp-done { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--line-2); background: var(--bg-3); font-weight: 500; font-size: 12.5px; }
.pp-done:hover { border-color: var(--ok); color: var(--ok); }
.pp-done.on { background: color-mix(in srgb, var(--ok) 18%, transparent); border-color: transparent; color: var(--ok); }
.pp-rep { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pp-body { flex: 1; overflow-y: auto; min-height: 0; padding: 14px 16px 28px; display: flex; flex-direction: column; gap: 14px; }
.pp-body > * { flex-shrink: 0; }
.pp-title { width: 100%; resize: none; border: 1px solid transparent; background: transparent; font-size: 18px; font-weight: 600; line-height: 1.3; padding: 4px 6px; margin: 0 -6px; border-radius: 6px; outline: none; overflow: hidden; width: calc(100% + 12px); }
.pp-title:hover { border-color: var(--line-2); }
.pp-title:focus { border-color: var(--accent); background: var(--bg-2); }
.pp-warn { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--info); background: color-mix(in srgb, var(--info) 12%, transparent); padding: 6px 10px; border-radius: 7px; }
.pp-fields { display: flex; flex-direction: column; gap: 2px; }
.pp-field { display: grid; grid-template-columns: 92px minmax(0, 1fr); align-items: start; gap: 8px; min-height: 34px; }
.pp-label { display: flex; align-items: center; gap: 7px; color: var(--text-3); font-size: 12.5px; height: 32px; }
.pp-value { min-width: 0; display: flex; flex-direction: column; justify-content: center; min-height: 32px; }
.pp-pick { display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0 8px; margin-left: -8px; border-radius: 6px; border: 1px solid transparent; background: none; max-width: calc(100% + 8px); align-self: flex-start; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pp-pick:hover { background: var(--bg-3); }
.pp-flag { display: inline-flex; }
.pp-dates { display: flex; flex-direction: column; gap: 6px; padding: 2px 0 4px; }
.pp-daterow { display: flex; align-items: flex-end; gap: 6px; flex-wrap: wrap; }
.pp-daterow label { display: flex; flex-direction: column; gap: 2px; font-size: 11px; color: var(--text-3); }
.pp-date, .pp-time { height: 28px; border: 1px solid var(--line-2); border-radius: 6px; background: var(--bg-2); padding: 0 6px; font-size: 12px; outline: none; }
.pp-date:focus, .pp-time:focus { border-color: var(--accent); }
.pp-date { width: 124px; } .pp-time { width: 96px; }
.pp-arrow { color: var(--text-3); padding-bottom: 5px; }
.pp-quickdates { display: flex; flex-wrap: wrap; gap: 4px; }
.pp-qd { height: 22px; padding: 0 8px; border-radius: 11px; border: 1px solid var(--line-2); background: none; font-size: 11.5px; color: var(--text-2); }
.pp-qd:hover { color: var(--text); border-color: var(--line-3); }
.pp-qd.clear:hover { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 50%, transparent); }
.pp-hint { font-size: 11.5px; color: var(--text-3); }
.pp-labels { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; padding: 6px 0; }
.pp-add { display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px; border-radius: 11px; border: 1px dashed var(--line-3); background: none; color: var(--text-3); font-size: 11.5px; flex: none; }
.pp-add:hover { color: var(--text); border-color: var(--text-3); }
.pp-value .toggle { font-size: 12.5px; color: var(--text-2); min-height: 32px; }
.pp-sec { display: flex; flex-direction: column; gap: 6px; border-top: 1px solid var(--line); padding-top: 12px; }
.pp-sech { display: flex; align-items: center; gap: 7px; color: var(--text-2); font-size: 12.5px; min-height: 24px; }
.pp-sech.sub { margin-top: 6px; font-size: 11.5px; color: var(--text-3); }
.pp-mini { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--line-2); background: var(--bg-2); font-size: 11.5px; color: var(--text-2); }
.pp-mini:hover { color: var(--text); border-color: var(--line-3); }
.pp-bar { height: 4px; border-radius: 2px; background: var(--bg-4); overflow: hidden; }
.pp-bar > span { display: block; height: 100%; background: var(--ok); }
.pp-ck { display: flex; flex-direction: column; }
.pp-ck-row { display: flex; align-items: center; gap: 8px; min-height: 30px; border-radius: 6px; padding: 0 4px; margin: 0 -4px; }
.pp-ck-row:hover { background: var(--bg-2); }
.pp-ck-row.done .pp-ck-text { color: var(--text-3); text-decoration: line-through; }
.pp-ck-text { flex: 1; border: 0; background: none; outline: none; height: 28px; font-size: 13px; }
.pp-x { width: 22px; height: 22px; border: 0; background: none; color: var(--text-3); border-radius: 5px; display: grid; place-items: center; opacity: 0; padding: 0; flex: none; }
.pp-ck-row:hover .pp-x, .pp-link:hover .pp-x, .pp-comment:hover .pp-x { opacity: 1; }
.pp-x:hover { background: var(--bg-4); color: var(--text); }
.pp-ck-add { height: 30px; border: 1px dashed var(--line-2); border-radius: 6px; background: none; padding: 0 9px; outline: none; font-size: 12.5px; }
.pp-ck-add:focus { border-style: solid; border-color: var(--accent); }
.pp-link { display: flex; align-items: center; gap: 7px; min-height: 28px; padding: 0 4px; margin: 0 -4px; border-radius: 6px; font-size: 12.5px; }
.pp-link:hover { background: var(--bg-2); }
.pp-link.done .pp-linktitle { text-decoration: line-through; color: var(--text-3); }
.pp-link .dim { font-size: 11.5px; flex: none; }
.pp-linktitle { flex: 1; text-align: left; border: 0; background: none; padding: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); }
.pp-linktitle:hover { text-decoration: underline; }
.pp-empty { font-size: 12px; color: var(--text-3); }
.pp-notes, .pp-cin { width: 100%; resize: none; border: 1px solid var(--line-2); border-radius: 7px; background: var(--bg-2); padding: 7px 9px; outline: none; font-size: 13px; line-height: 1.45; min-height: 34px; overflow: hidden; }
.pp-notes:focus, .pp-cin:focus { border-color: var(--accent); }
.pp-comments { display: flex; flex-direction: column; gap: 8px; }
.pp-comments:empty { display: none; }
.pp-comment { position: relative; background: var(--bg-2); border-radius: 8px; padding: 7px 30px 7px 10px; }
.pp-comment .pp-x { position: absolute; top: 4px; right: 4px; }
.pp-cmeta { display: flex; gap: 8px; align-items: baseline; font-size: 11.5px; }
.pp-ctext { white-space: pre-wrap; font-size: 12.5px; margin-top: 2px; user-select: text; word-break: break-word; }
.pp-foot { font-size: 11px; color: var(--text-3); border-top: 1px solid var(--line); padding-top: 10px; }

/* ---------- Dialogs and popovers ---------- */
.ppop { display: flex; flex-direction: column; gap: 10px; }
.ppop > b { font-size: 12.5px; }
.ppop-row { display: grid; grid-template-columns: 72px minmax(0, 1fr); align-items: center; gap: 8px; font-size: 12.5px; color: var(--text-2); }
.ppop-row .select, .ppop-row select { width: 100%; }
.ppop-foot { display: flex; justify-content: flex-end; }
.ppop .pp-date { width: 100%; height: 32px; }
.pq { display: flex; flex-direction: column; gap: 10px; }
.pq-in, .pgoal-in { height: 38px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--line-2); background: var(--bg-1); font-size: 14px; outline: none; width: 100%; }
.pq-in:focus, .pgoal-in:focus { border-color: var(--accent); }
.pq-row { display: flex; align-items: center; gap: 8px; }
.pq-added { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--ok); max-height: 120px; overflow: auto; }
.pq-added > div { display: flex; gap: 6px; align-items: center; }
.pgoal { display: flex; flex-direction: column; gap: 10px; }
.pgoal .dim { font-size: 12px; }
.prv { display: flex; flex-direction: column; gap: 10px; }
.prv > .dim { font-size: 12px; }
.prv-top { display: flex; align-items: center; gap: 10px; }
.prv-top > b { font-size: 14.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.prv-dl { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-3); flex: none; }
.prv-list { display: flex; flex-direction: column; max-height: 48vh; overflow: auto; border: 1px solid var(--line); border-radius: 8px; }
.prv-row { display: flex; align-items: center; gap: 8px; padding: 3px 10px; border-bottom: 1px solid var(--line); min-height: 36px; }
.prv-row:last-child { border-bottom: 0; }
.prv-row.off { opacity: .45; }
.prv-row input[type="checkbox"] { accent-color: var(--accent); width: 15px; height: 15px; flex: none; margin: 0; }
.prv-ms { width: 14px; color: var(--text-3); display: grid; flex: none; }
.prv-title { flex: 1; height: 28px; border: 1px solid transparent; background: none; border-radius: 5px; padding: 0 6px; outline: none; }
.prv-title:hover { border-color: var(--line-2); }
.prv-title:focus { border-color: var(--accent); background: var(--bg-1); }
.prv-date { font-size: 12px; color: var(--text-3); white-space: nowrap; flex: none; min-width: 110px; text-align: right; }
.prv-warn { font-size: 12px; color: var(--warn); }
.prv-warn:empty { display: none; }
.pnext { display: flex; flex-direction: column; gap: 6px; }
.pnext > .muted { margin-bottom: 4px; font-size: 12.5px; }
.pnext-row { display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg-1); text-align: left; color: var(--text); }
.pnext-row:hover { border-color: var(--line-3); }
.pnext-n { width: 22px; height: 22px; border-radius: 50%; background: var(--bg-4); display: grid; place-items: center; font-size: 11.5px; font-weight: 700; flex: none; }
.pnext-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.pnext-main b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.pnext-main .dim { font-size: 12px; }
.pstat { display: flex; flex-direction: column; gap: 10px; }
.pstat > .dim { font-size: 12px; }
.pstat-md { max-height: 55vh; overflow: auto; background: var(--bg-1); border: 1px solid var(--line); border-radius: 8px; padding: 6px 16px; user-select: text; }
.pfx { display: flex; flex-direction: column; gap: 6px; max-height: 60vh; overflow: auto; }
.pfx-row { display: flex; align-items: center; gap: 8px; padding: 7px 8px 7px 10px; border-radius: 8px; background: var(--bg-1); border: 1px solid var(--line); font-size: 12.5px; }
.pfx-row > svg { flex: none; color: var(--warn); }
.ppl { display: flex; flex-direction: column; gap: 18px; }
.ppl-sec { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.ppl-sec > b { font-size: 13px; }
.ppl-hint { font-size: 12px; color: var(--text-3); margin-bottom: 2px; }
.ppl-row { display: flex; align-items: center; gap: 8px; width: 100%; }
.ppl-row .dim { font-size: 12px; white-space: nowrap; min-width: 56px; text-align: right; }
.ppl-name { flex: 1; height: 30px; border: 1px solid var(--line-2); border-radius: 6px; background: var(--bg-1); padding: 0 8px; outline: none; }
.ppl-name:focus { border-color: var(--accent); }
`;
