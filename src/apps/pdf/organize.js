// Organize pages: every page as a card you can drag into a new order, rotate, duplicate, delete, pull out into its
// own PDF or split off. Files dropped between cards are inserted right there.
import { h, clear, clamp, pickFiles } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, sep, dropdown, slider } from '../../core/ui.js';

export function createOrganizer(P) {
  const grid = h('div.po-grid');
  const countEl = h('span.po-count');
  const selBtns = [];
  const sbtn = (o) => { const b = button(o); selBtns.push(b); return b; };
  let size = P.settings.get('pdf.orgSize', 150), sel = new Set(), anchor = -1;
  const bar = h('div.po-bar',
    h('div.po-title', icon('layout-grid', 16), h('span', 'Organize pages'), countEl),
    h('div.spacer'),
    button({ icon: 'plus', label: 'Insert', size: 'sm', iconRight: 'chevron-down', onClick: (e) => insertMenu(e.currentTarget, insertIndex()) }),
    sep(),
    sbtn({ icon: 'rotate-ccw', size: 'sm', title: 'Rotate left', onClick: () => P.rotatePages(selected(), -90) }),
    sbtn({ icon: 'rotate-cw', size: 'sm', title: 'Rotate right', onClick: () => P.rotatePages(selected(), 90) }),
    sbtn({ icon: 'copy', size: 'sm', title: 'Duplicate', onClick: () => { const idx = selected(); P.duplicatePages(idx); } }),
    sbtn({ icon: 'file-output', label: 'Extract', size: 'sm', title: 'Save the selected pages as a new PDF', onClick: (e) => P.extractMenu(e.currentTarget, selected()) }),
    button({ icon: 'scissors', label: 'Split', size: 'sm', title: 'Split this PDF into several files', onClick: () => P.splitDialog() }),
    sbtn({ icon: 'trash', size: 'sm', title: 'Delete', onClick: () => del() }),
    sep(),
    h('div.po-size', icon('zoom-out', 14), slider({ min: 90, max: 260, step: 10, value: size, onInput: (v) => { size = v; P.settings.set('pdf.orgSize', v); render(); } }).el, icon('zoom-in', 14)),
    button({ label: 'Done', variant: 'primary', size: 'sm', onClick: () => close() }));
  const hint = h('div.po-hint', 'Drag pages to reorder them. Click to select, Ctrl or Shift + click to select more, right-click for options. Drop PDF files or pictures between pages to insert them.');
  const el = h('div.po', { tabIndex: -1 }, bar, hint, grid);
  let isOpen = false;

  const selected = () => { const d = P.doc(); return d ? d.pages.map((p, i) => (sel.has(p.id) ? i : -1)).filter((i) => i >= 0) : []; };
  const insertIndex = () => { const s = selected(); return s.length ? s[s.length - 1] + 1 : P.doc()?.pages.length || 0; };
  function insertMenu(anchorEl, at) {
    dropdown(anchorEl, [
      { label: 'Blank page', icon: 'file-plus', onClick: () => P.insertBlank(at) },
      { label: 'Pages from a PDF…', icon: 'file-input', onClick: async () => { const f = await pickFiles({ accept: 'application/pdf,.pdf', multiple: true }); if (f?.length) P.insertFiles(f, at); } },
      { label: 'Pictures as pages…', icon: 'image-plus', onClick: async () => { const f = await pickFiles({ accept: 'image/*', multiple: true }); if (f?.length) P.insertFiles(f, at); } },
    ]);
  }
  function del() { const idx = selected(); if (!idx.length) return; P.deletePages(idx); sel = new Set(); }
  function updateSel() {
    const d = P.doc(); const n = sel.size;
    countEl.textContent = d ? (n ? `${n} of ${d.pages.length} selected` : `${d.pages.length} page${d.pages.length === 1 ? '' : 's'}`) : '';
    for (const b of selBtns) b.disabled = !n;
    for (const c of grid.children) c.classList?.toggle('sel', sel.has(c.dataset.id));
  }
  function render() {
    const d = P.doc(); if (!d || !isOpen) return; clear(grid);
    const keep = new Set(d.pages.map((p) => p.id)); for (const id of [...sel]) if (!keep.has(id)) sel.delete(id);
    grid.style.setProperty('--po-size', size + 'px');
    d.pages.forEach((pe, k) => {
      const card = h('div.po-card', { draggable: true, dataset: { id: pe.id, k } },
        h('div.po-thumb', P.thumbs.thumb(pe, size)),
        h('div.po-foot', h('span.po-num', String(k + 1)), pe.rot ? h('span.po-rot', icon('rotate-cw', 11), `${pe.rot}°`) : null, h('div.spacer'),
          iconBtn('rotate-ccw', 'Rotate left', (e) => { e.stopPropagation(); P.rotatePages([k], -90); }), iconBtn('rotate-cw', 'Rotate right', (e) => { e.stopPropagation(); P.rotatePages([k], 90); }), iconBtn('trash', 'Delete', (e) => { e.stopPropagation(); P.deletePages([k]); })));
      card.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        if (e.shiftKey && anchor >= 0) { const [a, b] = [Math.min(anchor, k), Math.max(anchor, k)]; if (!(e.ctrlKey || e.metaKey)) sel = new Set(); for (let i = a; i <= b; i++) sel.add(d.pages[i].id); }
        else if (e.ctrlKey || e.metaKey) { sel.has(pe.id) ? sel.delete(pe.id) : sel.add(pe.id); anchor = k; }
        else { sel = new Set([pe.id]); anchor = k; }
        updateSel();
      });
      card.addEventListener('dblclick', () => { close(); P.goTo(k); });
      card.addEventListener('contextmenu', (e) => { if (!sel.has(pe.id)) { sel = new Set([pe.id]); anchor = k; updateSel(); } P.pageMenu(e, selected(), { inOrganizer: true }); });
      card.addEventListener('dragstart', (e) => { if (!sel.has(pe.id)) { sel = new Set([pe.id]); anchor = k; updateSel(); } e.dataTransfer.setData('application/x-enterprise-page', String(k)); e.dataTransfer.effectAllowed = 'move'; requestAnimationFrame(() => { for (const c of grid.querySelectorAll('.po-card.sel')) c.classList.add('dragging'); }); });
      card.addEventListener('dragend', () => { for (const c of grid.querySelectorAll('.dragging')) c.classList.remove('dragging'); marker.remove(); });
      grid.append(card);
    });
    updateSel();
  }
  // Where a drop lands: before the card under the pointer, or after it when past its middle.
  const marker = h('div.po-marker');
  function dropIndex(e) {
    const cards = [...grid.querySelectorAll('.po-card')]; if (!cards.length) return { at: 0 };
    let best = null, bd = Infinity;
    for (const c of cards) { const r = c.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2; const dd = Math.hypot((e.clientX - cx) * 0.6, e.clientY - cy); if (dd < bd) { bd = dd; best = { c, r, after: e.clientX > cx } }; }
    return { at: +best.c.dataset.k + (best.after ? 1 : 0), card: best.c, rect: best.r, after: best.after };
  }
  grid.addEventListener('dragover', (e) => {
    const t = e.dataTransfer.types; if (!t.includes('application/x-enterprise-page') && !t.includes('Files')) return;
    e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = t.includes('Files') ? 'copy' : 'move';
    const p = dropIndex(e); if (!p.card) return; const g = grid.getBoundingClientRect();
    Object.assign(marker.style, { left: (p.after ? p.rect.right + 6 : p.rect.left - 8) - g.left + grid.scrollLeft + 'px', top: p.rect.top - g.top + grid.scrollTop + 'px', height: p.rect.height + 'px' });
    if (!marker.isConnected) grid.append(marker);
  });
  grid.addEventListener('dragleave', (e) => { if (!grid.contains(e.relatedTarget)) marker.remove(); });
  grid.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation(); marker.remove(); const { at } = dropIndex(e);
    if (e.dataTransfer.files?.length) { P.insertFiles([...e.dataTransfer.files], at); return; }
    const idx = selected(); if (idx.length) P.movePages(idx, at);
  });
  el.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select')) return;
    const d = P.doc(); if (!d) return;
    if (e.key === 'Escape') { e.preventDefault(); if (sel.size) { sel = new Set(); updateSel(); } else close(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); del(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); sel = new Set(d.pages.map((p) => p.id)); updateSel(); }
    else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault(); const cols = Math.max(1, Math.round(grid.clientWidth / (size + 34))); const cur = anchor < 0 ? 0 : anchor;
      const n = clamp(cur + ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols })[e.key], 0, d.pages.length - 1);
      if (e.altKey && sel.size) { const idx = selected(); const to = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(0, idx[0] - (e.key === 'ArrowUp' ? cols : 1)) : Math.min(d.pages.length, idx[idx.length - 1] + 1 + (e.key === 'ArrowDown' ? cols : 1)); P.movePages(idx, to); return; }
      anchor = n; if (!e.shiftKey) sel = new Set(); sel.add(d.pages[n].id); updateSel(); grid.children[n]?.scrollIntoView({ block: 'nearest' });
    }
  });
  function open() { isOpen = true; el.classList.add('open'); render(); el.focus({ preventScroll: true }); P.onOrganize?.(true); }
  function close() { isOpen = false; el.classList.remove('open'); clear(grid); P.onOrganize?.(false); }
  return { el, open, close, refresh: () => { if (isOpen) render(); }, redraw: (ids) => { if (isOpen) P.thumbs.redraw(grid, ids); }, get isOpen() { return isOpen; }, selectIds: (ids) => { sel = new Set(ids); updateSel(); } };
}

export const ORGANIZE_CSS = `
.po { position: absolute; inset: 0; z-index: 20; background: var(--bg); display: none; flex-direction: column; min-height: 0; outline: none; }
.po.open { display: flex; }
.po-bar { display: flex; align-items: center; gap: 6px; padding: 8px 12px; border-bottom: 1px solid var(--line); background: var(--bg-1); flex-wrap: wrap; }
.po-title { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 13px; }
.po-count { font-weight: 400; color: var(--text-3); font-size: 12px; }
.po-size { display: flex; align-items: center; gap: 6px; color: var(--text-3); }
.po-size .slider { width: 110px; } .po-size .slider-label, .po-size .slider-value { display: none; }
.po-hint { font-size: 12px; color: var(--text-3); padding: 8px 16px 0; }
.po-grid { flex: 1; overflow: auto; padding: 18px 20px 60px; display: flex; flex-wrap: wrap; gap: 22px 24px; align-content: flex-start; position: relative; }
.po-card { width: calc(var(--po-size) + 10px); display: flex; flex-direction: column; gap: 6px; padding: 5px; border-radius: 10px; cursor: grab; border: 2px solid transparent; }
.po-card:hover { background: var(--bg-2); }
.po-card.sel { border-color: var(--accent); background: rgba(var(--accent-rgb), .1); }
.po-card.dragging { opacity: .35; }
.po-thumb { display: flex; align-items: center; justify-content: center; min-height: calc(var(--po-size) * 1.3); }
.po-foot { display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--text-2); height: 24px; }
.po-foot .icon-btn { width: 24px; height: 24px; opacity: 0; } .po-card:hover .po-foot .icon-btn, .po-card.sel .po-foot .icon-btn { opacity: 1; }
.po-num { font-weight: 600; padding-left: 4px; }
.po-rot { display: inline-flex; align-items: center; gap: 2px; font-size: 10.5px; color: var(--text-3); }
.po-marker { position: absolute; width: 3px; border-radius: 2px; background: var(--accent); pointer-events: none; box-shadow: 0 0 0 3px rgba(var(--accent-rgb), .25); }
`;
