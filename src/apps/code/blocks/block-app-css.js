// Styles for the block app editor (Design, Blocks, Code, preview and console).
export const BLOCK_APP_CSS = `
.ba{display:flex;flex-direction:column;height:100%;min-height:0;outline:none;background:var(--bg-1)}
.ba-bar{display:flex;align-items:center;gap:6px;padding:6px 10px;border-bottom:1px solid var(--line);background:var(--bg-2);flex:none;flex-wrap:wrap}
.ba-bar .sep{width:1px;height:20px;background:var(--line-2);margin:0 2px}
.ba-body{flex:1;display:flex;min-height:0}
.ba-main{position:relative;flex:1;min-width:0}
.ba-view{position:absolute;inset:0}
.ba-preview{width:380px;flex:none;display:flex;flex-direction:column;border-left:1px solid var(--line);background:var(--bg-1);min-height:0}
.ba-preview-head{display:flex;align-items:center;gap:8px;padding:6px 10px;border-bottom:1px solid var(--line);font-weight:600;color:var(--text-2)}
.ba-preview-head .toggle{font-weight:500}
.ba-preview-stage{position:relative;flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 1px 1px,var(--line) 1px,transparent 0) 0 0/16px 16px}
.ba-device{position:relative;border-radius:22px;overflow:hidden;background:#fff;box-shadow:0 0 0 7px var(--bg-4),0 0 0 8px var(--line-2),0 18px 40px rgba(0,0,0,.35);flex:none}
.ba-frame-box{position:absolute;left:0;top:0;transform-origin:0 0}
.ba-frame{display:block;border:0;background:#fff}
.ba-idle{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;color:var(--text-2);font-weight:600}
.ba-idle-play{width:72px;height:72px;border-radius:50%;border:0;background:#4f6bff;color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 10px 26px rgba(79,107,255,.45);transition:transform .12s}
.ba-idle-play:hover{transform:scale(1.06)}.ba-idle-play svg{margin-left:4px}
.ba-console{height:170px;flex:none;display:flex;flex-direction:column;border-top:1px solid var(--line);background:var(--bg-2)}
.ba-console-head{display:flex;align-items:center;gap:6px;padding:4px 8px 4px 10px;color:var(--text-2);font-weight:600;font-size:12px;border-bottom:1px solid var(--line)}
.ba-err-badge:not(:empty){background:var(--danger);color:#fff;border-radius:999px;padding:0 7px;font-size:11px;line-height:17px}
.ba-console-list{flex:1;overflow:auto;padding:4px 0;font:12px/1.5 var(--mono)}
.ba-log{display:flex;align-items:flex-start;gap:6px;padding:2px 10px;white-space:pre-wrap;word-break:break-word}
.ba-log svg{flex:none;margin-top:3px;opacity:.6}
.ba-log-info{color:var(--text-3)}
.ba-log-error{color:var(--danger);background:rgba(255,90,100,.08)}
.ba-log-error svg{opacity:1}
.ba-log .btn{flex:none;height:20px;padding:0 7px;font:600 11px var(--font)}
.ba-code{display:flex;flex-direction:column;background:var(--bg-2)}
.ba-code-note{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--line);color:var(--text-2);flex-wrap:wrap}
.ba-cm{flex:1;min-height:0;overflow:hidden}.ba-cm .cm-editor{height:100%}
.blk-host{background:var(--bg-1)}

/* designer */
.bd{display:flex;height:100%;min-height:0}
.bd-left{width:200px;flex:none;display:flex;flex-direction:column;border-right:1px solid var(--line);background:var(--bg-2);min-height:0}
.bd-head{padding:10px 12px 6px;font-weight:650;color:var(--text-2);font-size:12px;text-transform:uppercase;letter-spacing:.04em}
.bd-palette{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:4px 10px 10px;overflow:auto}
.bd-tile{display:flex;flex-direction:column;align-items:center;gap:5px;padding:10px 4px;border:1px solid var(--line);border-radius:10px;background:var(--bg-1);color:var(--text);font-size:12px;font-weight:600;cursor:grab;touch-action:none;user-select:none}
.bd-tile:hover{border-color:var(--line-3);background:var(--bg-3)}
.bd-tile svg{color:#4f6bff}
:root[data-theme="light"] .bd-tile svg{color:#3554e8}
.bd-tip{display:flex;gap:6px;align-items:flex-start;margin-top:auto;padding:10px 12px;color:var(--text-3);font-size:12px;line-height:1.4}
.bd-tip svg{flex:none;margin-top:2px}
.bd-center{flex:1;min-width:0;display:flex;flex-direction:column}
.bd-screens{display:flex;align-items:center;gap:4px;padding:6px 10px;border-bottom:1px solid var(--line);background:var(--bg-2);overflow-x:auto}
.bd-screens>*{flex:none}.bd-screens>.spacer{flex:1}.bd-screens>:last-child{width:120px}
.bd-made-for{color:var(--text-3);font-size:12px;font-weight:600;margin-right:2px}
.bd-screen-tab{display:flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:7px;border:1px solid transparent;background:none;color:var(--text-2);font-weight:600;white-space:nowrap}
.bd-screen-tab:hover{background:var(--bg-3)}
.bd-screen-tab.on{background:var(--bg-1);border-color:var(--line-2);color:var(--text)}
.bd-stage-wrap{position:relative;flex:1;min-height:0;overflow:auto;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 1px 1px,var(--line) 1px,transparent 0) 0 0/18px 18px}
.bd-stage{display:flex;align-items:center;justify-content:center;padding:24px}
.bd-device{position:relative;overflow:hidden;background:#fff;border-radius:26px;box-shadow:0 0 0 8px var(--bg-4),0 0 0 9px var(--line-2),0 22px 50px rgba(0,0,0,.3)}
.bd-device.bd-tablet{border-radius:20px}.bd-device.bd-desktop{border-radius:10px;box-shadow:0 0 0 5px var(--bg-4),0 0 0 6px var(--line-2),0 22px 50px rgba(0,0,0,.3)}
.bd-device>.ea-app{position:absolute;left:0;top:0;transform-origin:0 0}
.ea-design .ea-c{cursor:pointer}
.ea-design .ea-c:hover{outline:1.5px dashed rgba(79,107,255,.65);outline-offset:2px}
.ea-design .ea-c.ea-sel{outline:2.5px solid #4f6bff;outline-offset:2px}
.ea-design .ea-row{outline:1.5px dashed #cbd5e1;outline-offset:0;min-height:48px;padding:5px;border-radius:10px}
.ea-design .ea-row.ea-sel{outline:2.5px solid #4f6bff}
.ea-design .ea-space{background:repeating-linear-gradient(45deg,rgba(148,163,184,.14) 0 6px,transparent 6px 12px);border-radius:6px;align-self:stretch}
.ea-design .ea-c *{pointer-events:none}.ea-design .ea-c .ea-c{pointer-events:auto}
.ea-design input,.ea-design select,.ea-design textarea{caret-color:transparent}
.ea-design-hint{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-weight:600;pointer-events:none}
.ea-row-empty{flex:1;color:#94a3b8;font-size:13px;font-weight:600;text-align:center;padding:8px;pointer-events:none}
.bd-drop-line{position:absolute;display:none;background:#4f6bff;border-radius:3px;pointer-events:none;box-shadow:0 0 0 3px rgba(79,107,255,.25);z-index:5}
.bd-ghost{position:fixed;left:0;top:0;z-index:10000;pointer-events:none;display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:8px;background:var(--bg-2);border:1px solid var(--line-2);box-shadow:var(--shadow);font-weight:600}
.bd-dragging,.bd-dragging *{cursor:grabbing!important}
.bd-right{width:290px;flex:none;border-left:1px solid var(--line);background:var(--bg-2);overflow:auto}
.bd-inspector{padding:12px 14px 24px;display:flex;flex-direction:column;gap:10px}
.bd-insp-head{display:flex;align-items:center;gap:10px}
.bd-insp-head .grow{min-width:0}
.bd-insp-icon{width:34px;height:34px;border-radius:9px;background:rgba(79,107,255,.14);color:#4f6bff;display:flex;align-items:center;justify-content:center;flex:none}
.bd-insp-type{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--text-3)}
.bd-insp-name{font-weight:650;font-size:15px}
.bd-insp-head .input{width:100%;font-weight:650}
.bd-insp-desc{color:var(--text-3);font-size:12px;line-height:1.45}
.bd-insp-sep{height:1px;background:var(--line);margin:6px 0}
.bd-insp-foot{margin-top:6px}
.bd-prop{display:flex;flex-direction:column;gap:5px}
.bd-prop-label{font-size:12px;font-weight:600;color:var(--text-2)}
.bd-prop .input,.bd-prop textarea{width:100%}
.bd-prop .segmented{align-self:flex-start;flex-wrap:wrap}
.bd-size{display:flex;gap:8px;align-items:center}
.bd-colors{display:grid;grid-template-columns:repeat(8,22px);gap:5px;align-items:center}
.bd-sw{width:22px;height:22px;border-radius:6px;border:0;box-shadow:inset 0 0 0 1px rgba(128,128,128,.45);padding:0}
.bd-sw.on{outline:2px solid #4f6bff;outline-offset:2px}
.bd-sw-none{background:linear-gradient(135deg,transparent 45%,var(--danger) 45%,var(--danger) 55%,transparent 55%),var(--bg-1)}
.bd-colors .color-input{width:22px;height:22px}
.bd-emoji-btn{display:flex;align-items:center;gap:8px;height:36px;padding:0 10px;border-radius:8px;border:1px solid var(--line-2);background:var(--bg-1);align-self:flex-start}
.bd-emoji-btn span{font-size:22px;line-height:1}
.bd-emoji-pop{padding:8px;display:flex;flex-direction:column;gap:8px}
.bd-emoji-grid{display:grid;grid-template-columns:repeat(10,1fr);gap:2px}
.bd-emoji-grid button{border:0;background:none;font-size:20px;padding:3px;border-radius:6px}
.bd-emoji-grid button:hover{background:var(--bg-3)}
.bd-img-pick{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.bd-img-opt{height:40px;min-width:40px;border-radius:8px;border:1px solid var(--line-2);background:var(--bg-1);padding:2px 8px;font-weight:600;color:var(--text-2)}
.bd-img-opt img{height:34px;width:34px;object-fit:contain}
.bd-img-opt.on{outline:2px solid #4f6bff;outline-offset:1px}
.bd-pics{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.bd-pic{position:relative;border:1px solid var(--line);border-radius:8px;background:var(--checker);aspect-ratio:1;overflow:hidden}
.bd-pic img{width:100%;height:100%;object-fit:contain}
.bd-pic .btn{position:absolute;right:2px;top:2px;background:var(--bg-2)}

/* lessons and checks */
.ba-panel{width:320px;flex:none;display:flex;flex-direction:column;background:var(--bg-2);border-left:1px solid var(--line);min-height:0;overflow:hidden}
.ba-panel-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--line);font-weight:650}
.ba-panel-body{padding:12px;overflow:auto;display:flex;flex-direction:column;gap:10px}
.ba-check{display:flex;gap:8px;align-items:flex-start;padding:8px 10px;border-radius:8px;background:var(--bg-1);line-height:1.45}
.ba-check svg{flex:none;margin-top:2px}
.ba-check.error svg{color:var(--danger)}.ba-check.warn svg{color:var(--warn)}.ba-check.tip svg{color:var(--info)}.ba-check.ok svg{color:var(--ok)}
.ba-check .btn{margin-top:4px}
.ba-lessons{display:flex;flex-direction:column;gap:6px}
.ba-lesson{display:flex;gap:10px;align-items:center;padding:10px;border-radius:10px;border:1px solid var(--line);background:var(--bg-1);text-align:left;color:var(--text)}
.ba-lesson:hover{border-color:var(--line-3)}
.ba-lesson-ic{width:34px;height:34px;border-radius:9px;display:flex;align-items:center;justify-content:center;color:#fff;flex:none}
.ba-lesson .small{color:var(--text-3)}
.ba-steps{display:flex;flex-direction:column;gap:6px}
.ba-step{display:flex;gap:8px;align-items:flex-start;padding:8px 10px;border-radius:8px;line-height:1.45;color:var(--text-3)}
.ba-step.now{background:rgba(79,107,255,.1);color:var(--text);box-shadow:inset 0 0 0 1px rgba(79,107,255,.35)}
.ba-step.done{color:var(--text-2)}
.ba-step-dot{width:20px;height:20px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;background:var(--bg-4);color:var(--text-2);margin-top:1px}
.ba-step.now .ba-step-dot{background:#4f6bff;color:#fff}
.ba-step.done .ba-step-dot{background:var(--ok);color:#fff}
.ba-hint{font-size:12px;color:var(--text-2);background:var(--bg-1);border-radius:8px;padding:8px 10px;border-left:3px solid var(--warn)}
.ba-checks{display:flex;flex-direction:column;gap:8px}
.ba-check .btn{margin-top:6px;margin-right:6px}
.ba-lesson-top{display:flex;align-items:center;gap:10px}
.ba-progress{height:6px;border-radius:999px;background:var(--bg-4);overflow:hidden;margin:2px 0 4px}
.ba-progress>div{height:100%;border-radius:999px;transition:width .4s ease}
.ba-step-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.ba-step .ba-hint{margin-top:8px}
@keyframes ba-flash{0%{box-shadow:0 0 0 0 rgba(34,197,94,.7)}100%{box-shadow:0 0 0 14px rgba(34,197,94,0)}}
.ba-panel.ba-flash{animation:ba-flash .7s ease-out}
.ba-celebrate{text-align:center;padding:10px 0;font-size:15px;font-weight:650}
.ba-celebrate .big{font-size:40px}
`;
