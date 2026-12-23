export const CODE_CSS = `
.code { height: 100%; }
.code .app-layout { height: 100%; }
.code-side { width: 230px; }
.code-tree { flex: 1; overflow: auto; padding: 4px 0 12px; font-size: 13px; }
.code-tree-empty { padding: 20px 14px; color: var(--text-3); line-height: 2; }
.code-node { display: flex; align-items: center; gap: 6px; padding: 3px 8px; cursor: pointer; color: var(--text-2); white-space: nowrap; }
.code-node:hover { background: var(--bg-3); color: var(--text); }
.code-node.sel { background: rgba(var(--accent-rgb), .15); color: var(--text); }
.code-node span { overflow: hidden; text-overflow: ellipsis; }
.code-node.dir { color: var(--text-2); font-weight: 500; }
.code-dirty { color: var(--warn); font-size: 10px; }
.code-main-row { flex: 1; display: flex; min-height: 0; }
.code-editor-col { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.code-tabs { display: flex; overflow-x: auto; background: var(--bg-1); border-bottom: 1px solid var(--line); flex: none; scrollbar-width: none; }
.code-tab { display: flex; align-items: center; gap: 6px; padding: 0 4px 0 12px; height: 34px; border-right: 1px solid var(--line); color: var(--text-3); cursor: pointer; white-space: nowrap; font-size: 12.5px; }
.code-tab.on { background: var(--bg); color: var(--text); box-shadow: inset 0 2px 0 var(--accent); }
.code-tab .btn { opacity: .5; } .code-tab:hover .btn { opacity: 1; }
.code-editor-wrap { position: relative; flex: 1; min-height: 0; }
.code-editor { position: absolute; inset: 0; }
.code-editor .cm-editor { height: 100%; } .code-editor .cm-editor.cm-focused { outline: none; }
.code-empty { position: absolute; inset: 0; background: var(--bg); display: none; }
.code-preview { width: 46%; display: flex; flex-direction: column; border-left: 1px solid var(--line); background: #fff; min-width: 0; }
.code-preview-bar { display: flex; align-items: center; gap: 6px; padding: 4px 6px 4px 10px; background: var(--bg-2); border-bottom: 1px solid var(--line); color: var(--text-3); font-size: 12px; }
.code-preview-url { font-family: var(--mono); }
.code-preview-frame { flex: 1; border: 0; width: 100%; background: #fff; }
.code-bottom { height: 200px; display: flex; flex-direction: column; border-top: 1px solid var(--line); background: var(--bg-1); flex: none; }
.code-out-tabs { display: flex; align-items: center; padding-right: 6px; flex: none; }
.code-out-tabs .tabs { border-bottom: 0; }
.code-out-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.code-output { flex: 1; margin: 0; padding: 8px 12px; overflow: auto; font: 12.5px/1.55 var(--mono); white-space: pre-wrap; color: var(--text); }
.code-output .err { color: var(--danger); } .code-output .ok { color: var(--ok); } .code-output .warn { color: var(--warn); } .code-output .dim { color: var(--text-3); }
.code-term { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.code-term-row { display: flex; align-items: center; gap: 8px; padding: 4px 12px 8px; font: 12.5px var(--mono); }
.code-term-cwd { color: var(--ok); white-space: nowrap; }
.code-term-in { flex: 1; border: 0; background: transparent; outline: none; font: 12.5px var(--mono); color: var(--text); }
.code-target { width: 170px; height: 28px; font-size: 12px; }
.code-status { display: flex; gap: 6px; }
.code-status .chip { height: 24px; font-size: 11.5px; }
.code-templates { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 10px; }
.code-template { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 14px; border-radius: 12px; border: 1px solid var(--line-2); background: var(--bg-3); text-align: left; color: var(--text); }
.code-template:hover { border-color: var(--accent); }
.code-template-icon { width: 38px; height: 38px; border-radius: 10px; display: grid; place-items: center; background: var(--bg-4); }
.code-template-name { font-weight: 650; }
.diff { border: 1px solid var(--line-2); border-radius: 8px; overflow: hidden; font: 12px/1.5 var(--mono); }
.diff-head { display: flex; gap: 10px; padding: 4px 10px; background: var(--bg-3); color: var(--text-2); }
.diff-head span:first-child { flex: 1; }
.diff-add { color: var(--ok); } .diff-del { color: var(--danger); }
.diff-body { max-height: 260px; overflow: auto; background: var(--bg-1); }
.diff-line { white-space: pre; padding: 0 8px; }
.diff-line.add { background: rgba(52, 209, 127, .14); } .diff-line.del { background: rgba(255, 90, 100, .14); text-decoration: line-through; text-decoration-color: rgba(255,90,100,.5); }
.diff-sign { display: inline-block; width: 14px; color: var(--text-3); }
.diff-gap { color: var(--text-3); text-align: center; background: var(--bg-2); }

.code-block-host { position: absolute; inset: 0; z-index: 3; background: var(--bg-1); }
.code-block-host > .ba { position: absolute; inset: 0; }
.code-block-loading { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 10px; color: var(--text-2); font-weight: 600; }
.code-blocks-mode > .app-toolbar, .code-blocks-mode .code-preview, .code-blocks-mode .code-main-row > .resizer, .code-blocks-mode > .resizer.y, .code-blocks-mode > .code-bottom { display: none !important; }
.code-template-sections { display: flex; flex-direction: column; gap: 10px; }
.code-template-head { display: flex; align-items: center; gap: 7px; font-weight: 650; font-size: 13.5px; margin-top: 4px; }
.code-template-head .muted { font-weight: 500; color: var(--text-3); font-size: 12.5px; }
.code-template { position: relative; }
.code-template-level { position: absolute; top: 12px; right: 12px; font-size: 10.5px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: var(--bg-4); color: var(--text-2); white-space: nowrap; }
/* Commands panel: each language's everyday commands */
.code-cmds { width: 400px; display: flex; flex-direction: column; border-left: 1px solid var(--line); background: var(--bg-1); min-width: 0; }
.code-cmds-head { display: flex; align-items: center; gap: 7px; padding: 4px 6px 4px 10px; background: var(--bg-2); border-bottom: 1px solid var(--line); color: var(--text-2); font-size: 12.5px; min-height: 36px; }
.code-cmds-title { font-weight: 650; color: var(--text); }
.code-cmds-lang { height: 26px; font-size: 12px; max-width: 150px; }
.code-cmds-search { display: flex; align-items: center; gap: 6px; padding: 6px 6px 6px 10px; border-bottom: 1px solid var(--line); color: var(--text-3); }
.code-cmds-q { flex: 1; min-width: 0; height: 28px; font-size: 12.5px; }
.code-cmds-count { font-size: 11.5px; color: var(--text-3); white-space: nowrap; }
.code-cmds-body { flex: 1; overflow: auto; padding-bottom: 24px; }
.code-cmds-sec-head { position: sticky; top: 0; z-index: 1; width: 100%; display: flex; align-items: center; gap: 6px; padding: 7px 10px; border: 0; border-bottom: 1px solid var(--line); background: var(--bg-2); color: var(--text-2); font: 650 11.5px var(--font, inherit); letter-spacing: .04em; text-transform: uppercase; cursor: pointer; text-align: left; }
.code-cmds-sec-head:hover { color: var(--text); }
.code-cmds-sec-n { margin-left: auto; font-weight: 500; color: var(--text-3); letter-spacing: 0; }
.code-cmd { padding: 9px 10px 11px 12px; border-bottom: 1px solid var(--line); }
.code-cmd:hover { background: rgba(var(--accent-rgb), .04); }
.code-cmd-head { display: flex; align-items: center; gap: 6px; min-height: 24px; }
.code-cmd-title { font-weight: 600; font-size: 13px; color: var(--text); }
.code-cmd-tag { display: inline-flex; align-items: center; gap: 3px; font-size: 10.5px; font-weight: 600; padding: 1px 6px; border-radius: 999px; background: rgba(var(--accent-rgb), .14); color: var(--accent); }
.code-cmd-actions { margin-left: auto; display: flex; gap: 1px; opacity: .55; transition: opacity .12s; }
.code-cmd:hover .code-cmd-actions, .code-cmd:focus-within .code-cmd-actions { opacity: 1; }
.code-cmd-code { margin: 6px 0 7px; padding: 8px 10px; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; font: 12px/1.55 var(--mono); white-space: pre; overflow-x: auto; tab-size: 4; color: var(--text); }
.code-cmd-desc { font-size: 12.5px; line-height: 1.5; color: var(--text-2); }
.code-cmds-empty { padding: 24px 16px; display: flex; flex-direction: column; gap: 10px; align-items: flex-start; font-size: 13px; line-height: 1.5; }
.code-cmds-empty-title { font-weight: 650; font-size: 14px; }
.code-cmds-langs { display: flex; flex-wrap: wrap; gap: 6px; }
.cr-kw { color: #c678dd; } .cr-str { color: #98c379; } .cr-num { color: #d19a66; } .cr-com { color: #7f848e; font-style: italic; }
:root[data-theme="light"] .cr-kw { color: #a626a4; } :root[data-theme="light"] .cr-str { color: #3f8f3b; } :root[data-theme="light"] .cr-num { color: #986801; } :root[data-theme="light"] .cr-com { color: #8a8d94; }
/* Build: compile the project into an app */
.code-build-btn { display: inline-flex; align-items: center; }
.code-build-btn > .btn:first-child { border-top-right-radius: 0; border-bottom-right-radius: 0; }
.code-build-btn > .btn + .btn { border-top-left-radius: 0; border-bottom-left-radius: 0; width: 22px; margin-left: 1px; }
.code-build-host, .code-build { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.code-build-head { flex: none; padding: 8px 12px; border-bottom: 1px solid var(--line); display: flex; flex-direction: column; gap: 6px; }
.code-build-state { display: flex; align-items: center; gap: 10px; min-height: 30px; }
.code-build-state > .icon { flex: none; }
.code-build-state.ok > .icon { color: var(--ok); } .code-build-state.bad > .icon { color: var(--danger); } .code-build-state.warn > .icon { color: var(--warn); } .code-build-state.idle > .icon { color: var(--text-3); }
.code-build-text { flex: 1; min-width: 0; }
.code-build-title { font-weight: 600; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.code-build-sub { font-size: 12px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.code-build-actions { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
.code-build-note { font-size: 12px; color: var(--text-2); display: flex; gap: 6px; align-items: flex-start; }
.code-build-note .icon { flex: none; margin-top: 2px; color: var(--info); }
.code-build-problems { flex: none; max-height: 45%; overflow: auto; border-bottom: 1px solid var(--line); padding: 4px 0; }
.code-problem { display: flex; align-items: flex-start; gap: 8px; padding: 3px 12px; font-size: 12.5px; cursor: pointer; }
.code-problem:hover { background: var(--bg-3); }
.code-problem .icon { flex: none; margin-top: 2px; }
.code-problem.error .icon { color: var(--danger); } .code-problem.warning .icon { color: var(--warn); } .code-problem.note .icon { color: var(--info); }
.code-problem-msg { flex: 1; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.code-problem-code { margin-left: 6px; font: 11px var(--mono); color: var(--text-3); }
.code-problem-loc { flex: none; font: 11.5px var(--mono); color: var(--text-3); max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; }
.code-problem.outside { cursor: default; opacity: .75; }
.code-build-log { flex: 1; min-height: 0; overflow: auto; padding: 6px 12px; font: 12px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
.code-build-log .bl-sys { color: var(--text-3); } .code-build-log .bl-cmd { color: var(--accent); } .code-build-log .bl-out { color: var(--text-2); }
.code-build-log .bl-ok { color: var(--ok); font-weight: 600; } .code-build-log .bl-fail { color: var(--danger); font-weight: 600; } .code-build-log .bl-note { color: var(--warn); }
.code-spin { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--line-2); border-top-color: var(--accent); animation: code-spin .8s linear infinite; flex: none; box-sizing: border-box; }
@keyframes code-spin { to { transform: rotate(360deg); } }
.code-progress { display: flex; flex-direction: column; gap: 3px; }
.code-progress-bar { height: 6px; border-radius: 3px; background: var(--bg-4); overflow: hidden; }
.code-progress-bar > div { height: 100%; background: var(--accent); transition: width .2s; }
.code-progress-bar.indeterminate > div { animation: code-indet 1.3s ease-in-out infinite; }
@keyframes code-indet { 0% { margin-left: -30%; } 100% { margin-left: 100%; } }
.code-progress-text { font-size: 12px; color: var(--text-3); overflow-wrap: anywhere; }
.code-tab-badge { margin-left: 6px; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 8px; font-size: 10.5px; line-height: 16px; text-align: center; color: #fff; background: var(--text-3); box-sizing: border-box; }
.code-tab-badge.err { background: var(--danger); } .code-tab-badge.warn { background: var(--warn); color: #222; } .code-tab-badge.busy { background: var(--accent); }
.code-run-row { border-top: 1px solid var(--line); padding-top: 6px; }
.code-run-row .icon { color: var(--accent); flex: none; }
.code-build-settings { display: flex; flex-direction: column; gap: 14px; }
.code-build-field { display: flex; flex-direction: column; gap: 5px; }
.code-build-field .segmented { align-self: flex-start; }
.code-build-label { font-weight: 600; font-size: 12.5px; }
.code-tools-intro { display: flex; gap: 12px; align-items: flex-start; justify-content: space-between; }
.code-tools-intro p { margin: 0 0 8px; }
.code-tools { max-height: min(60vh, 560px); overflow: auto; margin: 0 -4px; padding: 0 4px; }
.code-tools-group { font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--text-3); margin: 14px 0 6px; }
.code-tool { display: flex; gap: 12px; align-items: flex-start; padding: 8px 10px; border: 1px solid var(--line); border-radius: var(--r); margin-bottom: 6px; }
.code-tool-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.code-tool-name { display: flex; align-items: center; gap: 6px; font-weight: 600; flex-wrap: wrap; }
.code-tool.on .code-tool-name > .icon { color: var(--ok); } .code-tool:not(.on) .code-tool-name > .icon { color: var(--text-3); }
.code-tool-ver { font: 11.5px var(--mono); color: var(--text-3); font-weight: 400; }
.code-tool-missing { font-size: 11.5px; color: var(--text-3); font-weight: 400; }
.code-tool-path { font: 11px var(--mono); color: var(--text-3); overflow-wrap: anywhere; }
.code-tool-actions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; flex: none; max-width: 45%; }
.code-tool-progress { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
.code-tool-progress:empty { display: none; }
.code-tools-loading { display: flex; gap: 8px; align-items: center; padding: 16px 4px; color: var(--text-3); }
.code-tools-foot { margin-top: 10px; overflow-wrap: anywhere; }
.code-build-err { color: var(--danger); font-size: 12px; display: flex; gap: 6px; align-items: flex-start; overflow-wrap: anywhere; }
.code-build-err .icon { flex: none; margin-top: 1px; }
.code-cmdbox { display: flex; gap: 8px; align-items: center; background: var(--bg-2); border: 1px solid var(--line); border-radius: var(--r); padding: 6px 8px; margin: 4px 0 10px; }
.code-cmdbox code { flex: 1; min-width: 0; font: 12px var(--mono); overflow-wrap: anywhere; white-space: pre-wrap; }
.code-cmdbox-actions { display: flex; gap: 6px; flex: none; }
.code-missing { display: flex; flex-direction: column; gap: 8px; }
.code-need-title { font-weight: 600; margin-top: 4px; }
.code-need-rec { border: 1px solid var(--accent); border-radius: var(--r-lg); padding: 10px 12px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.code-need-rec-text { flex: 1; min-width: 240px; }
.code-need-rec .code-tool-progress { flex-basis: 100%; }
.code-need-or { margin-top: 4px; }
.code-need-opt { display: flex; gap: 10px; align-items: center; justify-content: space-between; padding: 6px 0; border-top: 1px solid var(--line); }
.code-howto p { margin: 0 0 10px; }
`;
