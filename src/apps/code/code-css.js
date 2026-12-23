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
`;
