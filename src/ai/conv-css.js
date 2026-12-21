export const CONV_CSS = `
.msg-status { font-size: 12px; color: var(--text-3); margin: 6px 0; display: flex; align-items: center; gap: 6px; }
.msg-status::before { content: ''; width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--accent); border-right-color: transparent; animation: spin 0.8s linear infinite; flex: none; }
.conv { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.conv-log { flex: 1; overflow-y: auto; padding: 18px 18px 8px; display: flex; flex-direction: column; gap: 18px; user-select: text; }
.conv.compact .conv-log { padding: 14px 12px 6px; gap: 14px; }
.conv-foot { padding: 8px 14px 14px; flex: none; }
.conv.compact .conv-foot { padding: 6px 10px 10px; }
.conv-box { border: 1px solid var(--line-2); background: var(--bg-2); border-radius: 14px; padding: 8px 8px 6px 12px; display: flex; flex-direction: column; gap: 6px; transition: border-color .12s, box-shadow .12s; }
.conv-box:focus-within { border-color: rgba(var(--accent-rgb), .8); box-shadow: 0 0 0 3px rgba(var(--accent-rgb), .15); }
.conv-input { border: 0; outline: none; background: transparent; resize: none; line-height: 1.5; font-size: 14px; max-height: 220px; padding: 2px 0; }
.conv-box-row { display: flex; align-items: center; gap: 4px; }
.conv-box-row .btn-primary { width: 30px; height: 30px; border-radius: 9px; padding: 0; }
.conv-engine { display: flex; align-items: center; gap: 5px; border: 0; background: transparent; color: var(--text-3); font-size: 12px; padding: 4px 6px; border-radius: 6px; max-width: 220px; }
.conv-engine span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.conv-engine:hover { background: var(--bg-4); color: var(--text); }
.conv-attach { display: flex; gap: 6px; flex-wrap: wrap; }
.conv-attach:empty { display: none; }
.conv-thumb { position: relative; width: 54px; height: 54px; border-radius: 8px; overflow: hidden; border: 1px solid var(--line-2); }
.conv-thumb img { width: 100%; height: 100%; object-fit: cover; }
.conv-thumb button { position: absolute; top: 2px; right: 2px; width: 18px; height: 18px; border-radius: 50%; border: 0; background: #000a; color: #fff; display: grid; place-items: center; padding: 0; }
.msg { display: flex; gap: 10px; max-width: 100%; }
.msg.user { justify-content: flex-end; }
.msg-bubble { background: var(--bg-4); border-radius: 14px 14px 4px 14px; padding: 9px 13px; max-width: 85%; display: flex; flex-direction: column; gap: 6px; white-space: pre-wrap; word-break: break-word; }
.msg-img { max-width: 240px; max-height: 200px; border-radius: 8px; }
.msg-avatar { width: 26px; height: 26px; border-radius: 8px; flex: none; display: grid; place-items: center; background: rgba(139, 123, 255, .16); color: #a497ff; margin-top: 1px; }
.msg-main { flex: 1; min-width: 0; }
.msg-body { display: flex; flex-direction: column; gap: 8px; }
.msg-actions { display: flex; align-items: center; gap: 2px; margin-top: 4px; opacity: 0; transition: opacity .12s; }
.msg:hover .msg-actions, .msg:last-child .msg-actions { opacity: 1; }
.msg-engine { font-size: 11px; color: var(--text-3); margin-left: 6px; }
.msg-think { border: 1px solid var(--line); border-radius: 8px; background: var(--bg-2); font-size: 12px; }
.msg-think summary { cursor: pointer; display: flex; align-items: center; gap: 6px; padding: 6px 10px; color: var(--text-3); list-style: none; }
.msg-think-text { padding: 2px 10px 10px; color: var(--text-3); white-space: pre-wrap; max-height: 220px; overflow: auto; }
.typing { display: flex; gap: 4px; padding: 6px 0; }
.typing span { width: 6px; height: 6px; border-radius: 50%; background: var(--text-3); animation: blink 1.2s infinite; }
.typing span:nth-child(2) { animation-delay: .2s; } .typing span:nth-child(3) { animation-delay: .4s; }
@keyframes blink { 0%, 80%, 100% { opacity: .25; } 40% { opacity: 1; } }
.tool-card { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 8px; background: var(--bg-2); border: 1px solid var(--line); font-size: 12.5px; color: var(--text-2); }
.tool-card .tool-name { font-weight: 600; color: var(--text); }
.tool-card .tool-sum { color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
.tool-card.done .ico { color: var(--ok); } .tool-card.error .ico { color: var(--danger); } .tool-card.skipped { opacity: .6; }
.ico.spin { animation: spin 1s linear infinite; }
.approve-card { border: 1px solid rgba(var(--accent-rgb), .5); background: rgba(var(--accent-rgb), .07); border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
.approve-head { display: flex; align-items: center; gap: 6px; color: var(--text-2); } .approve-head .ico { color: var(--accent); }
.approve-sum { font-size: 12px; color: var(--text-2); white-space: pre-wrap; max-height: 160px; overflow: auto; font-family: var(--mono); }
.approve-actions { display: flex; gap: 6px; }
.md { line-height: 1.6; font-size: 13.5px; word-break: break-word; }
.md > :first-child { margin-top: 0; } .md > :last-child { margin-bottom: 0; }
.md p { margin: 0 0 10px; } .md h2, .md h3, .md h4, .md h5 { margin: 14px 0 6px; font-size: 14px; } .md h2 { font-size: 15px; }
.md ul, .md ol { margin: 0 0 10px; padding-left: 22px; } .md li { margin: 3px 0; }
.md li.task { list-style: none; margin-left: -18px; display: flex; gap: 8px; align-items: baseline; }
.md .tick { width: 13px; height: 13px; border-radius: 3px; border: 1.5px solid var(--line-3); flex: none; transform: translateY(2px); }
.md .tick.on { background: var(--accent); border-color: var(--accent); }
.md code { font-family: var(--mono); font-size: .9em; background: var(--bg-4); padding: 1px 5px; border-radius: 4px; }
.md blockquote { margin: 0 0 10px; padding: 2px 12px; border-left: 3px solid var(--line-3); color: var(--text-2); }
.md hr { border: 0; border-top: 1px solid var(--line); margin: 12px 0; }
.md a { color: var(--accent); }
.md-table { overflow-x: auto; margin: 0 0 10px; } .md table { border-collapse: collapse; font-size: 12.5px; } .md th, .md td { border: 1px solid var(--line-2); padding: 5px 9px; text-align: left; } .md th { background: var(--bg-3); }
.md-code { border: 1px solid var(--line); border-radius: 10px; overflow: hidden; margin: 0 0 10px; background: var(--bg-1); }
.md-code-head { display: flex; align-items: center; justify-content: space-between; padding: 4px 6px 4px 12px; background: var(--bg-3); border-bottom: 1px solid var(--line); }
.md-code-lang { font-size: 11.5px; color: var(--text-3); font-family: var(--mono); }
.md-code-btn { display: inline-flex; align-items: center; gap: 4px; border: 0; background: transparent; color: var(--text-3); font-size: 11.5px; padding: 3px 7px; border-radius: 5px; }
.md-code-btn:hover { background: var(--bg-5); color: var(--text); }
.md-code pre { margin: 0; padding: 10px 12px; overflow-x: auto; font: 12.5px/1.55 var(--mono); }
.aip-head { display: flex; align-items: center; gap: 8px; height: var(--appbar-h); padding: 0 8px 0 14px; border-bottom: 1px solid var(--line); flex: none; color: #a497ff; }
.aip-title { font-weight: 600; color: var(--text); }
.aip-ctx { display: flex; align-items: center; gap: 4px; font-size: 11.5px; padding: 2px 8px; border-radius: 10px; background: var(--bg-3); }
.aip-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.aip-empty { display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; margin: auto 0; padding: 20px 8px; }
.aip-empty-icon { width: 48px; height: 48px; border-radius: 14px; display: grid; place-items: center; background: rgba(var(--accent-rgb), .14); color: var(--accent); }
.aip-empty-title { font-weight: 600; font-size: 14px; }
.aip-sugg { display: flex; flex-direction: column; gap: 6px; width: 100%; margin-top: 6px; }
.aip-chip { text-align: left; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text-2); border-radius: 10px; padding: 8px 12px; font-size: 12.5px; }
.aip-chip:hover { border-color: var(--accent); color: var(--text); }
`;
