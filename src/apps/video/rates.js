// Frame rates and timecode for the shared timeline of Enterprise Video and Enterprise Effects.
// Film and TV rates: 23.976, 29.97, 47.952 and 59.94 are 24, 30, 48 and 60 slowed by 1000/1001. Timecode counts
// frames at the whole-number rate (24 for 23.976), so at 23.976 it runs a little behind the clock, as on any film
// timeline; 29.97 and 59.94 can use drop-frame timecode, which skips frame numbers (never frames) to keep up with it.

export const RATES = [
  { fps: 24000 / 1001, label: '23.976', hint: 'film' },
  { fps: 24, label: '24', hint: 'film' },
  { fps: 25, label: '25', hint: 'TV in Europe and most of the world' },
  { fps: 30000 / 1001, label: '29.97', hint: 'TV in the Americas, most phones' },
  { fps: 30, label: '30', hint: 'web video' },
  { fps: 48000 / 1001, label: '47.952', hint: 'high frame rate film' },
  { fps: 48, label: '48', hint: 'high frame rate film' },
  { fps: 50, label: '50', hint: 'smooth motion' },
  { fps: 60000 / 1001, label: '59.94', hint: 'smooth motion' },
  { fps: 60, label: '60', hint: 'smooth motion, games' },
];

export const sameRate = (a, b) => a > 0 && b > 0 && Math.abs(a / b - 1) < 1e-4;
const known = (fps) => RATES.find((r) => sameRate(r.fps, fps));
/** The exact value for a rate given roughly (23.976 → 24000/1001). */
export const exactRate = (fps) => known(fps)?.fps ?? fps;
/** "23.976", "29.97", "24"… */
export const rateLabel = (fps) => known(fps)?.label ?? String(Math.round((fps || 30) * 1000) / 1000);
/** Whether timecode at this rate can be drop-frame (29.97 and 59.94). */
export const canDropFrame = (fps) => sameRate(fps, 30000 / 1001) || sameRate(fps, 60000 / 1001);
/** Whether the sequence shows drop-frame timecode (the usual choice at 29.97 and 59.94; it can be turned off). */
export const dropFrame = (seq) => canDropFrame(seq?.fps) && seq.dropFrame !== false;

/** The rate measured in a file, snapped to the film or TV rate it is meant to be (a phone's 29.98 is 29.97). */
const COMMON = [...RATES.map((r) => r.fps), 12, 15, 20, 100, 120000 / 1001, 120, 144, 240];
export function footageRate(fps) {
  if (!(fps > 0) || !isFinite(fps)) return null;
  let best = null, bd = Infinity;
  for (const r of COMMON) { const d = Math.abs(r / fps - 1); if (d < bd) { bd = d; best = r; } }
  return bd < 0.01 ? best : Math.round(fps * 1000) / 1000;
}
/** The timeline rate that suits footage at this rate: its own when it is a film or TV rate, else the nearest that
 * divides evenly (120 → 60, 119.88 → 59.94, 100 → 50, 15 → 30, 12 → 24), else 30. */
export function projectRateFor(fps) {
  fps = footageRate(fps); if (!fps) return null;
  if (known(fps)) return known(fps).fps;
  for (let k = 2; k <= 8; k++) { const hi = known(fps / k), lo = known(fps * k); if (hi) return hi.fps; if (lo) return lo.fps; }
  return 30;
}

/** The frame a time falls in (a hair of tolerance, so a time worked out as n / fps lands in frame n). */
export const frameAt = (t, fps) => Math.floor(t * fps + 1e-6);
/** The time a frame starts. */
export const frameTime = (n, fps) => n / fps;

/** Frame number → [hours, minutes, seconds, frames]. Drop-frame skips frame numbers 0 and 1 (59.94: 0 to 3) at the
 * start of every minute except each tenth one. */
export function frameToTimecode(n, fps, drop = false) {
  const base = Math.round(fps); n = Math.max(0, Math.floor(n));
  if (drop && canDropFrame(fps)) {
    const d = base === 60 ? 4 : 2, perMin = base * 60 - d, per10 = perMin * 10 + d;
    const tens = Math.floor(n / per10), m = n % per10;
    n += d * 9 * tens + (m > d ? d * Math.floor((m - d) / perMin) : 0);
  }
  return [Math.floor(n / (base * 3600)), Math.floor(n / (base * 60)) % 60, Math.floor(n / base) % 60, n % base];
}
/** [hours, minutes, seconds, frames] → frame number (the reverse of frameToTimecode). */
export function timecodeToFrame([hh, mm, ss, ff], fps, drop = false) {
  const base = Math.round(fps); let n = ((hh * 60 + mm) * 60 + ss) * base + ff;
  if (drop && canDropFrame(fps)) { const d = base === 60 ? 4 : 2, mins = hh * 60 + mm; n -= d * (mins - Math.floor(mins / 10)); }
  return n;
}

const p2 = (v) => String(v).padStart(2, '0');
/** Timecode for a time on the timeline. full: "01:02:03:04"; short: "2:03:04" (with hours when needed).
 * Drop-frame timecode puts a ";" before the frames. */
export function timecode(t, fps, { drop = false, full = false } = {}) {
  if (!isFinite(t)) t = 0;
  const neg = t < -1e-9, [hh, mm, ss, ff] = frameToTimecode(frameAt(Math.abs(t), fps), fps, drop), sep = drop && canDropFrame(fps) ? ';' : ':';
  const body = full ? `${p2(hh)}:${p2(mm)}:${p2(ss)}${sep}${p2(ff)}` : `${hh ? hh + ':' + p2(mm) : mm}:${p2(ss)}${sep}${p2(ff)}`;
  return (neg ? '-' : '') + body;
}
/** Timecode at the sequence's rate (and drop-frame setting). */
export const seqTimecode = (seq, t, full = false) => timecode(t, seq?.fps || 30, { drop: dropFrame(seq), full });

/** What someone typed to jump to: "1:02:03:04", "01;02;03;04", "2:03:04", "10" (frames), "1000" (= 10:00, read in
 * pairs from the right), "+12" or "-1:00" (from where the playhead is). Returns a time in seconds, or null. */
export function parseTimecode(text, seq, now = 0) {
  const fps = seq?.fps || 30, drop = dropFrame(seq);
  let s = String(text || '').trim(); if (!s) return null;
  const rel = /^[+-]/.test(s) ? (s[0] === '-' ? -1 : 1) : 0; if (rel) s = s.slice(1).trim();
  if (!/^[\d:;.,\s]+$/.test(s)) return null;
  let parts = s.split(/[:;.,\s]+/).filter((x) => x !== '');
  if (parts.length === 1 && !rel && parts[0].length > 2) { const d = parts[0]; parts = []; for (let i = d.length; i > 0; i -= 2) parts.unshift(d.slice(Math.max(0, i - 2), i)); }
  if (!parts.length || parts.length > 4) return null;
  const nums = parts.map(Number); if (nums.some((n) => !Number.isFinite(n))) return null;
  while (nums.length < 4) nums.unshift(0);
  const base = Math.round(fps);
  if (rel) { const [hh, mm, ss, ff] = nums; const frames = ((hh * 60 + mm) * 60 + ss) * base + ff; return Math.max(0, frameTime(frameAt(now, fps) + rel * frames, fps)); }
  const [hh, mm, ss, ff] = nums; if (ff >= base || ss >= 60 || mm >= 60) return null;
  return frameTime(timecodeToFrame(nums, fps, drop), fps);
}
