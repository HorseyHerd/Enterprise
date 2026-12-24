// Enterprise Learn: the app's look (ln- names only). The lesson player brings its own (lp-).
export const CSS = `
.ln { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--bg-1); color: var(--text); overflow: hidden; container: ln / inline-size; }
.ln *, .ln *::before, .ln *::after { box-sizing: border-box; }
.ln-top { display: flex; align-items: center; gap: 10px; padding: 8px 14px; border-bottom: 1px solid var(--line); background: var(--bg-2); flex: none; min-height: 52px; }
.ln-top[hidden] { display: none; }
.ln-crumb { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ln-cbadge { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; color: #fff; background: var(--c, #6366f1); flex: none; }
.ln-ctitle { font-weight: 650; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 280px; }
.ln-tabs { margin-left: 8px; }
.ln-grow { flex: 1; }
.ln-body { flex: 1; min-height: 0; overflow: auto; position: relative; }
.ln-body.ln-full { overflow: hidden; }
.ln-body.ln-full > .ln-ed { height: 100%; }
.ln-wrap { max-width: 1180px; margin: 0 auto; padding: 22px 28px 48px; }
.ln h1, .ln h2, .ln h3 { margin: 0; }
.ln-muted { color: var(--text-3); }
.ln-dim { color: var(--text-2); }

/* ---------- Home ---------- */
.ln-hero { display: flex; align-items: center; gap: 16px; margin-bottom: 18px; }
.ln-logo { width: 54px; height: 54px; border-radius: 16px; display: grid; place-items: center; color: #fff; background: linear-gradient(140deg, #e042c4, #7c5cff 70%, #3b82f6); box-shadow: 0 8px 22px rgba(124, 92, 255, .28); flex: none; }
.ln-hero h1 { font-size: 24px; font-weight: 750; letter-spacing: -.01em; }
.ln-hero p { margin: 2px 0 0; color: var(--text-2); }
.ln-learner { display: inline-flex; align-items: center; gap: 8px; padding: 6px 10px 6px 6px; border-radius: 99px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); cursor: pointer; font: inherit; }
.ln-learner:hover { border-color: var(--line-3); background: var(--bg-3); }
.ln-avatar { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 13px; background: var(--c, #6366f1); flex: none; }
.ln-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.ln-stat { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-radius: 14px; background: var(--bg-2); border: 1px solid var(--line); min-width: 0; }
.ln-stat-ic { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; flex: none; color: var(--c); background: color-mix(in srgb, var(--c) 14%, transparent); }
.ln-stat-v { font-size: 20px; font-weight: 750; line-height: 1.1; font-variant-numeric: tabular-nums; }
.ln-stat-l { font-size: 12.5px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ln-goalring { width: 40px; height: 40px; flex: none; }
.ln-goalring .t { fill: none; stroke: var(--bg-4); stroke-width: 5; }
.ln-goalring .f { fill: none; stroke: #f59e0b; stroke-width: 5; stroke-linecap: round; transform: rotate(-90deg); transform-origin: 20px 20px; }
.ln-row2 { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); gap: 12px; margin-bottom: 26px; }
.ln-continue { position: relative; overflow: hidden; display: flex; align-items: center; gap: 16px; padding: 18px 20px; border-radius: 16px; color: #fff; background: linear-gradient(120deg, var(--c, #6366f1), color-mix(in srgb, var(--c, #6366f1) 55%, #0f172a)); min-height: 112px; }
.ln-continue::after { content: ''; position: absolute; right: -40px; top: -40px; width: 180px; height: 180px; border-radius: 50%; background: rgba(255,255,255,.08); pointer-events: none; }
.ln-continue .ln-k { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; opacity: .85; }
.ln-continue b { display: block; font-size: 19px; margin: 3px 0 2px; }
.ln-continue span { opacity: .9; font-size: 13.5px; }
.ln-go { margin-left: auto; position: relative; z-index: 1; display: inline-flex; align-items: center; gap: 8px; padding: 11px 20px; border-radius: 12px; border: 0; background: #fff; color: #111827; font: inherit; font-weight: 700; cursor: pointer; box-shadow: 0 6px 18px rgba(0,0,0,.18); white-space: nowrap; }
.ln-go:hover { transform: translateY(-1px); }
.ln-empty-continue { background: var(--bg-2); color: var(--text); border: 1px dashed var(--line-3); }
.ln-empty-continue::after { display: none; }
.ln-reviewcard { padding: 16px 18px; border-radius: 16px; background: var(--bg-2); border: 1px solid var(--line); display: flex; flex-direction: column; gap: 8px; }
.ln-reviewcard h3 { font-size: 15px; display: flex; align-items: center; gap: 8px; }
.ln-rv { display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 10px; border: 0; background: transparent; color: var(--text); font: inherit; cursor: pointer; text-align: left; }
.ln-rv:hover { background: var(--bg-3); }
.ln-rv .ln-cbadge { width: 26px; height: 26px; border-radius: 8px; }
.ln-rv b { flex: 1; font-weight: 600; font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ln-count { min-width: 26px; height: 22px; padding: 0 8px; border-radius: 99px; display: inline-grid; place-items: center; font-size: 12px; font-weight: 700; background: color-mix(in srgb, #f59e0b 18%, transparent); color: #b45309; }
[data-theme="light"] .ln-count { color: #92400e; }
:root:not([data-theme="light"]) .ln-count { color: #fbbf24; }
.ln-sec { margin-top: 28px; }
.ln-sech { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
.ln-sech h2 { font-size: 17px; font-weight: 700; }
.ln-courses { display: grid; grid-template-columns: repeat(auto-fill, minmax(232px, 1fr)); gap: 14px; }
.ln-course { position: relative; display: flex; flex-direction: column; text-align: left; border-radius: 16px; border: 1px solid var(--line); background: var(--bg-2); color: var(--text); font: inherit; cursor: pointer; overflow: hidden; padding: 0; transition: transform .12s, box-shadow .12s, border-color .12s; }
.ln-course:hover { transform: translateY(-2px); box-shadow: 0 10px 28px rgba(0,0,0,.14); border-color: color-mix(in srgb, var(--c) 45%, var(--line)); }
.ln-course-top { height: 74px; display: flex; align-items: flex-end; padding: 12px 14px; background: linear-gradient(135deg, var(--c), color-mix(in srgb, var(--c) 60%, #111827)); color: #fff; position: relative; }
.ln-course-top .ico { opacity: .95; }
.ln-course-top::after { content: ''; position: absolute; right: 10px; top: 10px; width: 46px; height: 46px; border-radius: 14px; border: 2px solid rgba(255,255,255,.18); transform: rotate(14deg); }
.ln-course-b { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
.ln-course-b b { font-size: 15px; line-height: 1.3; }
.ln-meta { font-size: 12.5px; color: var(--text-3); }
.ln-pbar { height: 6px; border-radius: 99px; background: var(--bg-4); overflow: hidden; margin-top: auto; }
.ln-pbar > i { display: block; height: 100%; border-radius: 99px; background: var(--c, #6366f1); }
.ln-course-f { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text-2); }
.ln-course-f .ico { color: #f59e0b; }
.ln-course-new { align-items: center; justify-content: center; gap: 8px; min-height: 196px; border-style: dashed; color: var(--text-2); background: transparent; }
.ln-course-new:hover { color: var(--text); background: var(--bg-2); }
.ln-make { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 14px; }
.ln-aibox { padding: 18px; border-radius: 16px; background: linear-gradient(160deg, color-mix(in srgb, #7c5cff 10%, var(--bg-2)), var(--bg-2)); border: 1px solid color-mix(in srgb, #7c5cff 30%, var(--line)); display: flex; flex-direction: column; gap: 10px; }
.ln-aibox h3 { font-size: 15px; display: flex; align-items: center; gap: 8px; }
.ln-aibox p { margin: 0; font-size: 13px; color: var(--text-2); }
.ln-airow { display: flex; gap: 8px; flex-wrap: wrap; }
.ln-airow input { flex: 1; min-width: 200px; }
.ln-input { height: 38px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--line-2); background: var(--bg-1); color: var(--text); font: inherit; outline: none; }
.ln-input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(var(--accent-rgb), .18); }
.ln-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.ln-chip { padding: 5px 11px; border-radius: 99px; border: 1px solid var(--line-2); background: var(--bg-1); color: var(--text-2); font: inherit; font-size: 12.5px; cursor: pointer; }
.ln-chip:hover { color: var(--text); border-color: var(--line-3); }
.ln-tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.ln-tile { display: flex; gap: 12px; align-items: flex-start; padding: 14px; border-radius: 14px; border: 1px solid var(--line); background: var(--bg-2); color: var(--text); text-align: left; font: inherit; cursor: pointer; }
.ln-tile:hover { border-color: var(--line-3); background: var(--bg-3); }
.ln-tile .ln-stat-ic { width: 36px; height: 36px; border-radius: 10px; }
.ln-tile b { display: block; font-size: 14px; }
.ln-tile span { font-size: 12.5px; color: var(--text-3); }
.ln-samples { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
.ln-sample { display: flex; gap: 10px; align-items: center; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg-2); color: var(--text); font: inherit; text-align: left; cursor: pointer; }
.ln-sample:hover { border-color: color-mix(in srgb, var(--c) 50%, var(--line)); }
.ln-sample b { display: block; font-size: 13.5px; } .ln-sample span { font-size: 12px; color: var(--text-3); }
.ln-week { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: 14px; }
.ln-card { padding: 16px 18px; border-radius: 16px; background: var(--bg-2); border: 1px solid var(--line); }
.ln-card h3 { font-size: 14.5px; margin-bottom: 12px; }
.ln-bars { display: flex; align-items: flex-end; gap: 8px; height: 110px; }
.ln-bar { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px; height: 100%; justify-content: flex-end; }
.ln-bar i { width: 100%; max-width: 34px; border-radius: 7px 7px 3px 3px; background: var(--bg-4); min-height: 4px; }
.ln-bar.on i { background: linear-gradient(180deg, #a78bfa, #7c5cff); }
.ln-bar.today span { color: var(--text); font-weight: 700; }
.ln-bar span { font-size: 11.5px; color: var(--text-3); }
.ln-badges { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
.ln-badge { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 10px; background: var(--bg-1); border: 1px solid var(--line); font-size: 12.5px; color: var(--text-3); }
.ln-badge .ico { flex: none; }
.ln-badge.on { color: var(--text); border-color: color-mix(in srgb, #f59e0b 45%, var(--line)); background: color-mix(in srgb, #f59e0b 8%, var(--bg-1)); }
.ln-badge.on .ico { color: #f59e0b; }

/* ---------- Course map ---------- */
.ln-map { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 22px; align-items: start; }
.ln-unit { margin-bottom: 26px; }
.ln-unit-h { display: flex; align-items: baseline; gap: 10px; margin-bottom: 12px; }
.ln-unit-n { font-size: 11.5px; font-weight: 800; letter-spacing: .07em; text-transform: uppercase; color: var(--c); }
.ln-unit-h h2 { font-size: 18px; font-weight: 700; }
.ln-unit-p { margin-left: auto; font-size: 12.5px; color: var(--text-3); white-space: nowrap; }
.ln-lessons { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 10px; }
.ln-ls { position: relative; display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 14px; border: 1px solid var(--line); background: var(--bg-2); color: var(--text); font: inherit; text-align: left; cursor: pointer; min-height: 72px; transition: border-color .12s, transform .1s; }
.ln-ls:hover:not(:disabled) { border-color: color-mix(in srgb, var(--c) 55%, var(--line)); transform: translateY(-1px); }
.ln-ls:disabled { cursor: default; opacity: .55; }
.ln-ls-n { width: 38px; height: 38px; border-radius: 12px; display: grid; place-items: center; flex: none; font-weight: 800; font-size: 15px; color: var(--c); background: color-mix(in srgb, var(--c) 13%, transparent); }
.ln-ls.done .ln-ls-n { color: #fff; background: var(--c); }
.ln-ls.next { border-color: var(--c); box-shadow: 0 0 0 3px color-mix(in srgb, var(--c) 18%, transparent); }
.ln-ls.next::before { content: 'Next'; position: absolute; top: -9px; right: 12px; font-size: 10.5px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; padding: 2px 8px; border-radius: 99px; background: var(--c); color: #fff; }
.ln-ls-b { flex: 1; min-width: 0; }
.ln-ls-b b { display: block; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ln-ls-b span { font-size: 12px; color: var(--text-3); }
.ln-stars { display: inline-flex; gap: 1px; color: var(--bg-5); }
.ln-stars .on { color: #f59e0b; }
.ln-stars .ico { fill: currentColor; }
.ln-ls .ln-count { position: absolute; bottom: 8px; right: 10px; }
.ln-side { position: sticky; top: 0; display: flex; flex-direction: column; gap: 12px; }
.ln-side-card { padding: 18px; border-radius: 16px; background: var(--bg-2); border: 1px solid var(--line); display: flex; flex-direction: column; gap: 10px; }
.ln-side-card h3 { font-size: 13px; font-weight: 700; color: var(--text-3); text-transform: uppercase; letter-spacing: .05em; }
.ln-side-top { display: flex; align-items: center; gap: 14px; }
.ln-ring { width: 76px; height: 76px; flex: none; }
.ln-ring .t { fill: none; stroke: var(--bg-4); stroke-width: 8; }
.ln-ring .f { fill: none; stroke: var(--c, #6366f1); stroke-width: 8; stroke-linecap: round; transform: rotate(-90deg); transform-origin: 40px 40px; }
.ln-ring text { font: 800 17px var(--font); fill: var(--text); }
.ln-wide { justify-content: flex-start; width: 100%; }
.ln-desc { font-size: 13.5px; color: var(--text-2); line-height: 1.45; white-space: pre-wrap; }
.ln-emptyunit { padding: 16px; border-radius: 12px; border: 1px dashed var(--line-2); color: var(--text-3); font-size: 13.5px; }

/* ---------- Editor ---------- */
.ln-ed { display: grid; grid-template-columns: 250px minmax(0, 1fr) 300px; height: 100%; min-height: 0; }
.ln-ed.ln-noside { grid-template-columns: 250px minmax(0, 1fr); }
.ln-ol { border-right: 1px solid var(--line); background: var(--bg-2); overflow: auto; padding: 10px 8px 20px; }
.ln-ol-h { display: flex; align-items: center; gap: 6px; padding: 4px 6px 10px; }
.ln-ol-h b { font-size: 13px; color: var(--text-3); text-transform: uppercase; letter-spacing: .05em; flex: 1; }
.ln-ol-unit { margin-bottom: 8px; }
.ln-ol-uh { display: flex; align-items: center; gap: 6px; padding: 6px 6px; border-radius: 8px; font-weight: 650; font-size: 13px; color: var(--text-2); cursor: default; }
.ln-ol-uh:hover { background: var(--bg-3); }
.ln-ol-uh span { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ln-ol-act { opacity: 0; }
.ln-ol-uh:hover .ln-ol-act, .ln-ol-uh:focus-within .ln-ol-act { opacity: 1; }
.ln-ol-ls { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 8px 7px 14px; border-radius: 8px; border: 0; background: transparent; color: var(--text); font: inherit; font-size: 13.5px; text-align: left; cursor: pointer; }
.ln-ol-ls:hover { background: var(--bg-3); }
.ln-ol-ls.on { background: rgba(var(--accent-rgb), .14); color: var(--text); font-weight: 600; }
.ln-ol-ls span { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ln-ol-ls i { font-style: normal; font-size: 11.5px; color: var(--text-3); }
.ln-ol-ls .ln-dot { width: 7px; height: 7px; border-radius: 50%; background: #ef4444; flex: none; }
.ln-ol-ls .ln-dot.warn { background: #f59e0b; }
.ln-ol-add { display: flex; align-items: center; gap: 6px; padding: 5px 8px 5px 14px; border: 0; background: transparent; color: var(--text-3); font: inherit; font-size: 12.5px; cursor: pointer; border-radius: 8px; }
.ln-ol-add:hover { color: var(--text); background: var(--bg-3); }
.ln-ol-ls.ln-drag-over, .ln-ol-uh.ln-drag-over { box-shadow: inset 0 2px 0 var(--accent); }
.ln-edm { overflow: auto; padding: 18px 26px 80px; }
.ln-edm-in { max-width: 820px; margin: 0 auto; }
.ln-edh { display: flex; align-items: flex-start; gap: 10px; margin-bottom: 4px; }
.ln-title-in { flex: 1; font: 700 22px var(--font); color: var(--text); background: transparent; border: 1px solid transparent; border-radius: 8px; padding: 4px 8px; margin-left: -8px; outline: none; min-width: 0; }
.ln-title-in:hover { border-color: var(--line-2); } .ln-title-in:focus { border-color: var(--accent); background: var(--bg-2); }
.ln-desc-in { width: 100%; font: 14px var(--font); color: var(--text-2); background: transparent; border: 1px solid transparent; border-radius: 8px; padding: 4px 8px; margin: 0 0 6px -8px; outline: none; }
.ln-desc-in:hover { border-color: var(--line-2); } .ln-desc-in:focus { border-color: var(--accent); background: var(--bg-2); color: var(--text); }
.ln-edbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 6px 0 16px; }
.ln-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 99px; font-size: 12.5px; background: var(--bg-3); color: var(--text-2); }
.ln-qlist { display: flex; flex-direction: column; gap: 10px; }
.ln-qc { border-radius: 14px; border: 1px solid var(--line); background: var(--bg-2); transition: border-color .12s, box-shadow .12s; }
.ln-qc:hover { border-color: var(--line-2); }
.ln-qc.open { border-color: color-mix(in srgb, var(--accent) 55%, var(--line)); box-shadow: 0 6px 20px rgba(0,0,0,.08); }
.ln-qc.flagged { border-left: 3px solid #f59e0b; }
.ln-qc.bad { border-left: 3px solid #ef4444; }
.ln-qc-h { display: flex; align-items: center; gap: 10px; padding: 10px 10px 10px 12px; cursor: pointer; min-height: 52px; }
.ln-qn { width: 26px; height: 26px; border-radius: 8px; display: grid; place-items: center; font-size: 12px; font-weight: 750; background: var(--bg-4); color: var(--text-2); flex: none; }
.ln-qt { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 8px; border: 1px solid var(--line-2); background: var(--bg-1); color: var(--text-2); font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap; flex: none; }
.ln-qt:hover { color: var(--text); border-color: var(--line-3); }
.ln-qs { flex: 1; min-width: 0; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ln-qs.empty { color: var(--text-3); font-style: italic; }
.ln-qacts { display: flex; gap: 2px; flex: none; }
.ln-qc-b { padding: 4px 16px 16px 48px; display: flex; flex-direction: column; gap: 12px; }
.ln-qc-b[hidden] { display: none; }
.ln-f { display: flex; flex-direction: column; gap: 5px; }
.ln-f > label, .ln-flabel { font-size: 12px; font-weight: 650; color: var(--text-3); text-transform: uppercase; letter-spacing: .04em; display: flex; align-items: center; gap: 8px; }
.ln-ta, .ln-in { width: 100%; font: 14.5px/1.45 var(--font); color: var(--text); background: var(--bg-1); border: 1px solid var(--line-2); border-radius: 10px; padding: 9px 11px; outline: none; resize: vertical; }
.ln-ta:focus, .ln-in:focus { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(var(--accent-rgb), .15); }
.ln-ta.big { font-size: 16px; font-weight: 550; min-height: 46px; }
.ln-in.sm { width: 110px; } .ln-in.num { width: 130px; font-variant-numeric: tabular-nums; }
.ln-list { display: flex; flex-direction: column; gap: 6px; }
.ln-li { display: flex; align-items: center; gap: 8px; }
.ln-li .ln-in { flex: 1; min-width: 0; }
.ln-li .ln-in.right { border-color: color-mix(in srgb, #16a34a 60%, var(--line-2)); background: color-mix(in srgb, #16a34a 7%, var(--bg-1)); }
.ln-mark { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; border: 1.5px solid var(--line-3); background: transparent; color: transparent; cursor: pointer; flex: none; }
.ln-mark.sq { border-radius: 8px; }
.ln-mark:hover { border-color: #16a34a; color: color-mix(in srgb, #16a34a 50%, transparent); }
.ln-mark.on { background: #16a34a; border-color: #16a34a; color: #fff; }
.ln-handle { color: var(--text-3); cursor: grab; display: grid; place-items: center; width: 18px; flex: none; touch-action: none; }
.ln-li-n { width: 22px; text-align: center; color: var(--text-3); font-size: 12.5px; font-weight: 700; flex: none; }
.ln-arrow { color: var(--text-3); flex: none; }
.ln-addrow { align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px; border: 1px dashed var(--line-2); background: transparent; color: var(--text-2); font: inherit; font-size: 12.5px; cursor: pointer; }
.ln-addrow:hover { color: var(--text); border-color: var(--line-3); }
.ln-opts { display: flex; flex-wrap: wrap; gap: 14px; align-items: center; }
.ln-help { font-size: 12.5px; color: var(--text-3); line-height: 1.4; }
.ln-help code { font: 12px ui-monospace, Menlo, Consolas, monospace; background: var(--bg-3); padding: 1px 5px; border-radius: 5px; color: var(--text-2); }
.ln-media { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.ln-thumb { position: relative; display: inline-flex; border-radius: 10px; overflow: hidden; border: 1px solid var(--line-2); background: var(--bg-1); }
.ln-thumb img { display: block; max-height: 90px; max-width: 160px; object-fit: contain; }
.ln-thumb-x { position: absolute !important; top: 3px; right: 3px; background: rgba(0,0,0,.55) !important; color: #fff !important; }
.ln-audio { display: inline-flex; align-items: center; gap: 8px; padding: 4px 6px 4px 10px; border-radius: 99px; border: 1px solid var(--line-2); background: var(--bg-1); font-size: 12.5px; }
.ln-more { border-top: 1px dashed var(--line-2); padding-top: 10px; }
.ln-more > summary { cursor: pointer; font-size: 12.5px; color: var(--text-2); font-weight: 600; list-style: none; display: flex; align-items: center; gap: 6px; }
.ln-more > summary::-webkit-details-marker { display: none; }
.ln-more[open] > summary { margin-bottom: 10px; }
.ln-more-b { display: flex; flex-direction: column; gap: 12px; }
.ln-symbols { display: flex; flex-wrap: wrap; gap: 4px; }
.ln-sym { min-width: 30px; height: 28px; border-radius: 7px; border: 1px solid var(--line-2); background: var(--bg-1); color: var(--text); font: 14px var(--font); cursor: pointer; }
.ln-sym:hover { border-color: var(--accent); }
.ln-flag { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: 10px; background: color-mix(in srgb, #f59e0b 12%, transparent); font-size: 13px; }
.ln-flag .ico { color: #d97706; flex: none; }
.ln-flag span { flex: 1; }
.ln-prob { display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; color: #dc2626; }
.ln-prob.warn { color: #b45309; }
:root:not([data-theme="light"]) .ln-prob { color: #f87171; }
:root:not([data-theme="light"]) .ln-prob.warn { color: #fbbf24; }
.ln-hotedit { position: relative; display: inline-block; max-width: 100%; border-radius: 10px; overflow: hidden; border: 1px solid var(--line-2); cursor: crosshair; user-select: none; touch-action: none; }
.ln-hotedit img { display: block; max-width: 100%; max-height: 360px; pointer-events: none; }
.ln-zone { position: absolute; border: 2.5px solid #16a34a; background: rgba(22, 163, 74, .2); border-radius: 6px; }
.ln-zone button { position: absolute; top: -10px; right: -10px; width: 22px; height: 22px; border-radius: 50%; border: 0; background: #dc2626; color: #fff; display: grid; place-items: center; cursor: pointer; padding: 0; }
.ln-add { margin-top: 16px; padding: 14px; border-radius: 16px; border: 1px dashed var(--line-2); }
.ln-add-h { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; font-weight: 650; font-size: 14px; }
.ln-types { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
.ln-type { display: flex; align-items: center; gap: 9px; padding: 9px 10px; border-radius: 10px; border: 1px solid var(--line); background: var(--bg-2); color: var(--text); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.ln-type:hover { border-color: var(--accent); background: rgba(var(--accent-rgb), .07); }
.ln-type .ico { color: var(--accent); flex: none; }
.ln-type-menu { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 6px; width: 380px; }
.ln-edside { border-left: 1px solid var(--line); background: var(--bg-2); overflow: auto; padding: 14px; display: flex; flex-direction: column; gap: 16px; }
.ln-edside h3 { font-size: 12.5px; color: var(--text-3); text-transform: uppercase; letter-spacing: .05em; display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
.ln-cklist { display: flex; flex-direction: column; gap: 6px; }
.ln-ck { display: flex; gap: 8px; align-items: flex-start; padding: 8px 10px; border-radius: 10px; border: 0; background: var(--bg-1); color: var(--text); font: inherit; font-size: 12.5px; line-height: 1.4; text-align: left; cursor: pointer; }
.ln-ck:hover { background: var(--bg-3); }
.ln-ck .ico { flex: none; margin-top: 1px; }
.ln-ck.error .ico { color: #ef4444; } .ln-ck.warn .ico { color: #f59e0b; } .ln-ck.tip .ico { color: #3b82f6; }
.ln-allgood { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 10px; background: color-mix(in srgb, #16a34a 12%, transparent); font-size: 13px; }
.ln-allgood .ico { color: #16a34a; }
.ln-set { display: flex; flex-direction: column; gap: 10px; }

.ln-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ln-colors { display: flex; flex-wrap: wrap; gap: 6px; }
.ln-color { width: 22px; height: 22px; border-radius: 50%; border: 2px solid transparent; cursor: pointer; padding: 0; }
.ln-color.on { border-color: var(--text); box-shadow: 0 0 0 2px var(--bg-2) inset; }
.ln-review-list { display: flex; flex-direction: column; gap: 8px; max-height: 56vh; overflow: auto; padding: 2px; }
.ln-rq { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg-1); }
.ln-rq.off { opacity: .45; }
.ln-rq pre { margin: 0; flex: 1; white-space: pre-wrap; font: 13px/1.45 var(--font); color: var(--text); }
.ln-rq .ln-mark { margin-top: 1px; }
.ln-outline-ed { display: flex; flex-direction: column; gap: 10px; max-height: 52vh; overflow: auto; }
.ln-oe-u { border: 1px solid var(--line); border-radius: 12px; padding: 10px; display: flex; flex-direction: column; gap: 6px; background: var(--bg-1); }
.ln-oe-row { display: flex; gap: 6px; align-items: center; }
.ln-oe-row .ln-in { flex: 1; }
.ln-pairs-prev { max-height: 180px; overflow: auto; border: 1px solid var(--line); border-radius: 10px; font-size: 12.5px; }
.ln-pairs-prev table { width: 100%; border-collapse: collapse; }
.ln-pairs-prev td { padding: 5px 9px; border-bottom: 1px solid var(--line); }
.ln-kinds { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; }

/* ---------- Player overlay ---------- */
.ln-play { position: absolute; inset: 0; z-index: 20; background: var(--bg-1); display: flex; flex-direction: column; }
.ln-play > .lp { flex: 1; }

/* ---------- Results ---------- */
.ln-res-empty { max-width: 520px; margin: 40px auto; text-align: center; color: var(--text-2); display: flex; flex-direction: column; align-items: center; gap: 10px; }
.ln-runs { display: flex; flex-direction: column; gap: 10px; }
.ln-run { border: 1px solid var(--line); border-radius: 14px; background: var(--bg-2); overflow: hidden; }
.ln-run-h { display: flex; align-items: center; gap: 10px; padding: 12px 14px; cursor: pointer; }
.ln-run-h b { flex: 1; }
.ln-tablewrap { overflow: auto; border-top: 1px solid var(--line); }
.ln-table { border-collapse: collapse; width: 100%; font-size: 13px; }
.ln-table th, .ln-table td { padding: 7px 10px; border-bottom: 1px solid var(--line); text-align: left; white-space: nowrap; }
.ln-table th { font-size: 11.5px; color: var(--text-3); text-transform: uppercase; letter-spacing: .04em; position: sticky; top: 0; background: var(--bg-2); }
.ln-table td.ok { color: #16a34a; } .ln-table td.no { color: #dc2626; } .ln-table td.wait { color: #d97706; }
.ln-cell { display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 6px; font-size: 11px; font-weight: 800; }
.ln-cell.ok { background: color-mix(in srgb, #16a34a 18%, transparent); color: #16a34a; }
.ln-cell.no { background: color-mix(in srgb, #dc2626 16%, transparent); color: #dc2626; }
.ln-cell.wait { background: color-mix(in srgb, #f59e0b 18%, transparent); color: #d97706; cursor: pointer; }
.ln-cell.none { background: var(--bg-3); color: var(--text-3); }

/* ---------- Live class ---------- */
.ln-class { position: absolute; inset: 0; z-index: 25; background: var(--bg-1); display: flex; flex-direction: column; }
.ln-class-top { display: flex; align-items: center; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--line); background: var(--bg-2); }
.ln-class-body { flex: 1; overflow: auto; padding: 20px 26px; }
.ln-join { display: flex; gap: 22px; align-items: center; padding: 18px 20px; border-radius: 18px; background: var(--bg-2); border: 1px solid var(--line); margin-bottom: 18px; flex-wrap: wrap; }
.ln-join-url { font: 700 clamp(20px, 3.2vw, 34px) var(--font); letter-spacing: -.01em; user-select: all; word-break: break-all; }
.ln-join-code { font: 800 clamp(26px, 5vw, 52px) ui-monospace, Menlo, Consolas, monospace; letter-spacing: .12em; color: var(--accent); }
.ln-qr { background: #fff; padding: 10px; border-radius: 12px; flex: none; line-height: 0; }
.ln-qr svg { display: block; }
.ln-class-sub { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 30%; }
.ln-class-top .toggle { flex: none; }
.ln-class-setup { max-width: 660px; margin: 4px auto; display: flex; flex-direction: column; gap: 14px; }
.ln-class-setup h2 { margin: 0; font-size: 22px; letter-spacing: -.01em; }
.ln-class-setup p { margin: 0; line-height: 1.55; }
.ln-class-row { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 12px; align-items: center; }
.ln-class-row label { font-weight: 600; font-size: 13.5px; }
.ln-class-row .select { max-width: 100%; }
.ln-class-safe { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; }
.ln-class-safe .ico { flex: none; margin-top: 2px; }
.ln-class-go { height: 40px; padding: 0 18px; font-size: 14.5px; }
.ln-class-wrap { max-width: 1100px; margin: 0 auto; display: flex; flex-direction: column; gap: 6px; }
.ln-class-gap { margin-top: 18px; }
.ln-class-empty { display: flex; align-items: center; gap: 8px; padding: 12px 0; }
.ln-class-tip { margin-top: 16px; }
.ln-join-text { display: flex; flex-direction: column; gap: 6px; min-width: 0; flex: 1; }
.ln-join-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 4px; }
.ln-join-row .select { max-width: 220px; }
.ln-join.compact { padding: 10px 14px; gap: 16px; border-radius: 14px; }
.ln-join.compact .ln-join-url { font-size: clamp(16px, 2vw, 22px); }
.ln-join.compact .ln-qr { padding: 6px; border-radius: 8px; }
.ln-join.warn { border-color: #f59e0b; color: var(--text); }
.ln-join.warn > .ico { color: #f59e0b; flex: none; }
.ln-pill { display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border-radius: 99px; background: var(--bg-4); font-size: 12px; font-weight: 600; white-space: nowrap; }
.ln-pill.ok { background: color-mix(in srgb, #16a34a 16%, var(--bg-2)); color: #16a34a; }
.ln-prog { display: inline-block; vertical-align: middle; width: 110px; height: 8px; border-radius: 99px; background: var(--bg-4); overflow: hidden; }
.ln-prog i { display: block; height: 100%; background: var(--accent); border-radius: 99px; transition: width .3s; }
.ln-small { font-size: 12px; }
.ln-class-who { display: inline-flex; align-items: center; gap: 8px; }
.ln-class-who .ln-avatar { width: 24px; height: 24px; font-size: 11px; }
.ln-class-table td { vertical-align: middle; }
.ln-class-q { display: flex; flex-direction: column; gap: 14px; padding: 18px 4px; }
.ln-class-q h2 { margin: 0; font-size: 22px; }
.ln-class-prompt { font-size: clamp(20px, 2.6vw, 32px); font-weight: 700; line-height: 1.25; letter-spacing: -.01em; white-space: pre-wrap; }
.ln-class-img { max-height: 260px; max-width: 100%; align-self: flex-start; border-radius: 12px; border: 1px solid var(--line); }
.ln-class-stats { display: flex; gap: 10px; align-items: baseline; }
.ln-class-big { font-size: 38px; font-weight: 800; line-height: 1; }
.ln-class-clock { display: inline-flex; align-items: center; gap: 6px; font: 700 20px ui-monospace, Menlo, Consolas, monospace; color: var(--text-2); }
.ln-class-ans { padding: 12px 14px; border-radius: 12px; background: color-mix(in srgb, #16a34a 12%, var(--bg-2)); border: 1px solid color-mix(in srgb, #16a34a 40%, var(--line)); font-size: 15px; }
.ln-class-q .ln-dist-row { grid-template-columns: minmax(0, 320px) 1fr 44px; font-size: 15px; }
.ln-class-q .ln-dist-bar { height: 28px; }
.ln-pod .ln-avatar { width: 26px; height: 26px; font-size: 11.5px; }
.ln-class-pts { font-weight: 800; min-width: 48px; text-align: right; }
.ln-class-opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; }
.ln-class-opt { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-radius: 14px; background: var(--bg-2); border: 1px solid var(--line); font-size: 17px; font-weight: 600; }
.ln-class-done .ln-join-row { margin-top: 8px; }
@container ln (max-width: 760px) { .ln-class-row { grid-template-columns: 1fr; gap: 6px; } .ln-join { gap: 14px; } .ln-class-top { flex-wrap: wrap; } .ln-class-sub { max-width: 100%; } }
.ln-students { display: flex; flex-wrap: wrap; gap: 8px; }
.ln-student { display: inline-flex; align-items: center; gap: 8px; padding: 6px 10px 6px 6px; border-radius: 99px; background: var(--bg-2); border: 1px solid var(--line); font-size: 13.5px; animation: ln-pop .25s ease; }
.ln-student .ln-avatar { width: 24px; height: 24px; font-size: 11.5px; }
.ln-student.done { border-color: color-mix(in srgb, #16a34a 50%, var(--line)); }
.ln-live-q { padding: 18px 20px; border-radius: 16px; background: var(--bg-2); border: 1px solid var(--line); margin-bottom: 16px; }
.ln-live-q h2 { font-size: 22px; margin: 6px 0 12px; white-space: pre-wrap; }
.ln-dist { display: flex; flex-direction: column; gap: 6px; }
.ln-dist-row { display: grid; grid-template-columns: minmax(0, 220px) 1fr 44px; gap: 10px; align-items: center; font-size: 13.5px; }
.ln-dist-row span:first-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ln-dist-bar { height: 22px; border-radius: 6px; background: var(--bg-4); overflow: hidden; }
.ln-dist-bar i { display: block; height: 100%; background: #94a3b8; border-radius: 6px; transition: width .3s; }
.ln-dist-row.right .ln-dist-bar i { background: #16a34a; }
.ln-podium { display: flex; flex-direction: column; gap: 6px; max-width: 520px; }
.ln-pod { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-radius: 12px; background: var(--bg-2); border: 1px solid var(--line); }
.ln-pod b { flex: 1; } .ln-pod .n { width: 26px; font-weight: 800; color: var(--text-3); }
.ln-pod:first-child { border-color: #f59e0b; background: color-mix(in srgb, #f59e0b 10%, var(--bg-2)); }
@keyframes ln-pop { from { transform: scale(.7); opacity: 0; } to { transform: none; opacity: 1; } }

@container ln (max-width: 900px) {
  .ln-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ln-row2, .ln-make, .ln-week { grid-template-columns: minmax(0, 1fr); }
  .ln-map { grid-template-columns: minmax(0, 1fr); }
  .ln-side { position: static; order: -1; }
  .ln-ed { grid-template-columns: 210px minmax(0, 1fr); }
  .ln-edside { display: none; }
  .ln-wrap { padding: 16px 16px 40px; }
}
/* Tablets and mid-size windows: the lesson tools stay beside the question and the lesson list slides in instead
   (the shell marks it .as-drawer). */
@media (min-width: 761px) and (max-width: 1100px) {
  .ln-ed .ln-edside { display: flex; }
  .ln-ed:has(> .as-drawer) { grid-template-columns: minmax(0, 1fr) 280px; }
}
@container ln (max-width: 640px) {
  .ln-ed { grid-template-columns: minmax(0, 1fr); }
  .ln-ol { display: none; }
  .ln-tiles { grid-template-columns: minmax(0, 1fr); }
  .ln-qc-b { padding-left: 14px; }
  .ln-ctitle { max-width: 140px; }
}
/* Phones: the editor's lesson list and tools slide in from the sides; the course bar keeps to one row. */
@media (max-width: 760px) and (min-height: 501px) { .ln-ed .ln-ol { display: block; } .ln-ed .ln-edside { display: flex; } }
@media (max-width: 760px) { .ln-top { gap: 6px; padding: 6px 8px; min-height: 48px; } .ln-top .ln-ctitle { display: none; } .ln-top .segmented { flex: none; } .ln-top > .btn:not(.btn-icon) > span { display: none; } .ln-top > .btn:not(.btn-icon) { padding: 0 9px; } }
@media (max-width: 760px) { .ln-hero { gap: 12px; } .ln-hero h1 { font-size: 21px; } .ln-learner { padding: 4px; } .ln-learner > span:not(.ln-avatar), .ln-learner > svg { display: none; } }
@media (prefers-reduced-motion: reduce) { .ln * { animation: none !important; transition: none !important; } }
`;
