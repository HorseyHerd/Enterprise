// Tiny global event bus used for cross-app communication.
const handlers = new Map();
export const bus = {
  on(ev, fn) { if (!handlers.has(ev)) handlers.set(ev, new Set()); handlers.get(ev).add(fn); return () => handlers.get(ev)?.delete(fn); },
  once(ev, fn) { const off = bus.on(ev, (...a) => { off(); fn(...a); }); return off; },
  emit(ev, ...args) { for (const fn of [...(handlers.get(ev) || [])]) { try { fn(...args); } catch (e) { console.error('bus handler error', ev, e); } } },
};
