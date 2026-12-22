// Undo/redo helpers.
// JsonHistory: snapshot-based, ideal for JSON documents (timelines, sheets, slides, scenes).
// CommandHistory: do/undo pairs, ideal for bitmap edits.

/** Puts a snapshot back into a live object in place: keys the snapshot lacks (added after it was taken) are removed too. */
export function restoreInto(target, snap, keep = []) {
  for (const k of Object.keys(target)) if (!(k in snap) && !keep.includes(k)) delete target[k];
  return Object.assign(target, snap);
}

export class JsonHistory {
  constructor(getState, setState, { limit = 150, onChange } = {}) {
    this.get = getState; this.set = setState; this.limit = limit; this.onChange = onChange;
    this.undoStack = []; this.redoStack = []; this.last = null; this.lastLabel = ''; this.lastTime = 0;
  }
  /** Call BEFORE mutating the state. Rapid repeated checkpoints with the same label merge (e.g. slider drags). */
  checkpoint(label = 'Edit', { merge = true } = {}) {
    const snap = JSON.stringify(this.get());
    const now = performance.now();
    if (merge && label === this.lastLabel && now - this.lastTime < 900 && this.undoStack.length) { this.lastTime = now; return; }
    if (this.undoStack.length && this.undoStack[this.undoStack.length - 1].snap === snap) { this.lastLabel = label; this.lastTime = now; return; }
    this.undoStack.push({ snap, label }); if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0; this.lastLabel = label; this.lastTime = now; this.onChange?.();
  }
  undo() {
    const e = this.undoStack.pop(); if (!e) return false;
    this.redoStack.push({ snap: JSON.stringify(this.get()), label: e.label });
    this.set(JSON.parse(e.snap)); this.lastLabel = ''; this.onChange?.(); return e.label;
  }
  redo() {
    const e = this.redoStack.pop(); if (!e) return false;
    this.undoStack.push({ snap: JSON.stringify(this.get()), label: e.label });
    this.set(JSON.parse(e.snap)); this.lastLabel = ''; this.onChange?.(); return e.label;
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  clear() { this.undoStack = []; this.redoStack = []; this.onChange?.(); }
  labels() { return this.undoStack.map((e) => e.label); }
}

export class CommandHistory {
  constructor({ limit = 60, onChange } = {}) { this.limit = limit; this.onChange = onChange; this.undoStack = []; this.redoStack = []; }
  /** cmd: {label, undo(), redo()} (already applied) */
  push(cmd) { this.undoStack.push(cmd); if (this.undoStack.length > this.limit) this.undoStack.shift(); this.redoStack.length = 0; this.onChange?.(); }
  undo() { const c = this.undoStack.pop(); if (!c) return false; c.undo(); this.redoStack.push(c); this.onChange?.(); return c.label; }
  redo() { const c = this.redoStack.pop(); if (!c) return false; c.redo(); this.undoStack.push(c); this.onChange?.(); return c.label; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  clear() { this.undoStack = []; this.redoStack = []; this.onChange?.(); }
  labels() { return this.undoStack.map((c) => c.label); }
}
