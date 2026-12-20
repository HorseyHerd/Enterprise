// User settings persisted in localStorage (small, synchronous). API keys live here too,
// on this device only; they are sent only to the provider they belong to.
import { bus } from './bus.js';

const KEY = 'enterprise.settings.v1';
let data = {};
try { data = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { data = {}; }

const DEFAULTS = {
  theme: 'system',               // 'system' | 'dark' | 'light'
  accentMode: 'app',             // per-app accent colors
  reduceMotion: false,
  uiScale: 1,
  autosave: true,
  'ai.panelOpen': false,
  'ai.providers': {},            // { openai: {key, baseUrl, models:[]}, ... }
  'ai.default.chat': 'auto',
  'ai.default.code': 'auto',
  'ai.default.vision': 'auto',
  'ai.default.image': 'auto',
  'ai.default.stt': 'auto',
  'ai.helpStyle': 'suggest',     // 'suggest' (AI proposes, you approve) | 'apply'
  'onboarded': false,
};

function save() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { } }

export const settings = {
  get(k, def) { return k in data ? data[k] : def !== undefined ? def : DEFAULTS[k]; },
  set(k, v) { data[k] = v; save(); bus.emit('settings:' + k, v); bus.emit('settings', { key: k, value: v }); },
  patch(k, obj) { const cur = { ...(settings.get(k) || {}) }; Object.assign(cur, obj); settings.set(k, cur); },
  all() { return { ...DEFAULTS, ...data }; },
  reset() { data = {}; save(); bus.emit('settings', {}); },
  export() { const copy = { ...data }; const prov = { ...(copy['ai.providers'] || {}) }; for (const k in prov) prov[k] = { ...prov[k], key: prov[k].key ? '••••' : '' }; copy['ai.providers'] = prov; return copy; },
};
