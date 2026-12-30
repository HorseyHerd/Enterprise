// Undo/redo helpers.
// JsonHistory: snapshot-based, ideal for JSON documents (timelines, sheets, slides, scenes).
// CommandHistory: do/undo pairs, ideal for bitmap edits.

/** Puts a snapshot back into a live object in place: keys the snapshot lacks (added after it was taken) are removed too. */
export function restoreInto(target, snap, keep = []) {
  for (const k of Object.keys(target)) if (!(k in snap) && !keep.includes(k)) delete target[k];
  return Object.assign(target, snap);
}

export class JsonHistory {
  /** maxBytes: how much text the undo steps may hold in all (big 3D sculpts are megabytes each); the oldest steps go first. */
  constructor(getState, setState, { limit = 150, maxBytes = 192 * 1024 * 1024, onChange } = {}) {
    this.get = getState; this.set = setState; this.limit = limit; this.maxBytes = maxBytes; this.onChange = onChange;
    this.undoStack = []; this.redoStack = []; this.last = null; this.lastLabel = ''; this.lastTime = 0; this.bytes = 0;
  }
  trim() {
    let total = 0; for (const e of this.undoStack) total += e.snap.length; for (const e of this.redoStack) total += e.snap.length;
    while (total > this.maxBytes && this.undoStack.length > 1) total -= this.undoStack.shift().snap.length;
    this.bytes = total;
  }
  /** Call BEFORE mutating the state. Rapid repeated checkpoints with the same label merge (e.g. slider drags). */
  checkpoint(label = 'Edit', { merge = true } = {}) {
    if (this.group) return; // inside begin()…end(): the whole group is one step
    const snap = JSON.stringify(this.get());
    const now = performance.now();
    if (merge && label === this.lastLabel && now - this.lastTime < 900 && this.undoStack.length) { this.lastTime = now; return; }
    if (this.undoStack.length && this.undoStack[this.undoStack.length - 1].snap === snap) { this.undoStack[this.undoStack.length - 1].label = label; this.lastLabel = label; this.lastTime = now; this.onChange?.(); return; } // the step before changed nothing: this change takes its place
    this.undoStack.push({ snap, label }); if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0; this.lastLabel = label; this.lastTime = now; this.trim(); this.onChange?.();
  }
  undo() {
    if (this.group) this.end();
    const e = this.undoStack.pop(); if (!e) return false;
    this.redoStack.push({ snap: JSON.stringify(this.get()), label: e.label });
    this.set(JSON.parse(e.snap)); this.lastLabel = ''; this.trim(); this.onChange?.(); return e.label;
  }
  redo() {
    if (this.group) this.end();
    const e = this.redoStack.pop(); if (!e) return false;
    this.undoStack.push({ snap: JSON.stringify(this.get()), label: e.label });
    this.set(JSON.parse(e.snap)); this.lastLabel = ''; this.trim(); this.onChange?.(); return e.label;
  }
  /** Starts a group: every change until end() is one step to undo (a script run, say). */
  begin(label = 'Edit') {
    if (this.group) return;
    const n = this.undoStack.length; this.checkpoint(label, { merge: false });
    this.group = { label, pushed: this.undoStack.length > n };
  }
  /** Ends the group; a group that changed nothing leaves no step behind. */
  end() {
    const g = this.group; this.group = null; if (!g) return;
    const top = this.undoStack[this.undoStack.length - 1];
    if (g.pushed && top && top.snap === JSON.stringify(this.get())) { this.undoStack.pop(); this.onChange?.(); }
    this.lastLabel = ''; // the next change starts a step of its own
  }
  get grouping() { return !!this.group; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  clear() { this.group = null; this.undoStack = []; this.redoStack = []; this.bytes = 0; this.onChange?.(); }
  labels() { return this.undoStack.map((e) => e.label); }
}

export class CommandHistory {
  constructor({ limit = 60, onChange } = {}) { this.limit = limit; this.onChange = onChange; this.undoStack = []; this.redoStack = []; }
  /** cmd: {label, undo(), redo()} (already applied) */
  push(cmd) { this.pushes = (this.pushes || 0) + 1; this.undoStack.push(cmd); if (this.undoStack.length > this.limit) this.undoStack.shift(); this.redoStack.length = 0; this.onChange?.(); }
  /** A mark for combineSince: the steps pushed after it can be joined into one. */
  mark() { return this.pushes || 0; }
  /** Join the steps pushed since `mark` into one step (one undo takes all of them back). */
  combineSince(mark, label) {
    const n = Math.min(this.undoStack.length, (this.pushes || 0) - mark); if (n < 2) return;
    const list = this.undoStack.splice(this.undoStack.length - n, n);
    this.undoStack.push({ label: label || list[list.length - 1].label, undo: () => { for (let i = list.length - 1; i >= 0; i--) list[i].undo(); }, redo: () => { for (const c of list) c.redo(); } });
    this.onChange?.();
  }
  undo() { const c = this.undoStack.pop(); if (!c) return false; c.undo(); this.redoStack.push(c); this.onChange?.(); return c.label; }
  redo() { const c = this.redoStack.pop(); if (!c) return false; c.redo(); this.undoStack.push(c); this.onChange?.(); return c.label; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  clear() { this.undoStack = []; this.redoStack = []; this.onChange?.(); }
  labels() { return this.undoStack.map((c) => c.label); }
}
