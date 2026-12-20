// Lightweight chart renderer (bar, line, area, pie, scatter) for Enterprise Spreadsheets and Presents.
export const CHART_TYPES = [['bar', 'Bar', 'chart-column'], ['line', 'Line', 'chart-line'], ['area', 'Area', 'activity'], ['pie', 'Pie', 'chart-pie'], ['scatter', 'Scatter', 'circle-dot']];
const PALETTE = ['#4f86ff', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#14b8a6', '#ec4899', '#64748b'];

export function drawChart(canvas, type, data, { w = 460, h = 300, dark = true, scale } = {}) {
  const dpr = scale || devicePixelRatio || 1; canvas.width = w * dpr; canvas.height = h * dpr; canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  const x = canvas.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ink = dark ? '#e9ebf0' : '#1d1f23', muted = dark ? '#8b919c' : '#6b7280', grid = dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.08)';
  x.fillStyle = dark ? '#171a1f' : '#ffffff'; x.fillRect(0, 0, w, h);
  const { labels = [], series = [], title = '' } = data || {};
  let top = 16; if (title) { x.fillStyle = ink; x.font = '600 14px Inter, system-ui, sans-serif'; x.textAlign = 'left'; x.fillText(title, 16, 24); top = 38; }
  if (!series.length || !labels.length) { x.fillStyle = muted; x.font = '13px Inter, sans-serif'; x.textAlign = 'center'; x.fillText('Select numbers to chart', w / 2, h / 2); return; }
  // legend
  x.font = '11.5px Inter, system-ui, sans-serif'; let lx = 16; const ly = h - 14;
  const legendItems = type === 'pie' ? labels : series.map((s) => s.name);
  legendItems.slice(0, 8).forEach((name, i) => { x.fillStyle = PALETTE[i % PALETTE.length]; x.fillRect(lx, ly - 8, 10, 10); x.fillStyle = muted; x.textAlign = 'left'; const t = String(name).slice(0, 18); x.fillText(t, lx + 14, ly + 1); lx += x.measureText(t).width + 30; });
  const bottom = h - 34;
  if (type === 'pie') {
    const vals = series[0].values.map((v) => Math.max(0, v)); const total = vals.reduce((a, b) => a + b, 0) || 1;
    const cx = w / 2, cy = (top + bottom) / 2, r = Math.min(w, bottom - top) / 2 - 8; let a0 = -Math.PI / 2;
    vals.forEach((v, i) => { const a1 = a0 + (v / total) * Math.PI * 2; x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, r, a0, a1); x.closePath(); x.fillStyle = PALETTE[i % PALETTE.length]; x.fill(); x.strokeStyle = dark ? '#171a1f' : '#fff'; x.lineWidth = 2; x.stroke();
      if (v / total > 0.05) { const am = (a0 + a1) / 2; x.fillStyle = '#fff'; x.font = '600 11.5px Inter, sans-serif'; x.textAlign = 'center'; x.fillText(Math.round((v / total) * 100) + '%', cx + Math.cos(am) * r * 0.62, cy + Math.sin(am) * r * 0.62 + 4); } a0 = a1; });
    return;
  }
  const all = series.flatMap((s) => s.values); let min = Math.min(0, ...all), max = Math.max(0, ...all); if (max === min) max = min + 1;
  const step = niceStep((max - min) / 5); max = Math.ceil(max / step) * step; min = Math.floor(min / step) * step;
  x.font = '11px Inter, system-ui, sans-serif'; const yLabelW = Math.max(...[min, max].map((v) => x.measureText(fmt(v)).width)) + 12;
  const L = 12 + yLabelW, R = w - 14, T = top + 4, B = bottom - 18;
  const yOf = (v) => B - ((v - min) / (max - min)) * (B - T);
  x.strokeStyle = grid; x.lineWidth = 1; x.fillStyle = muted; x.textAlign = 'right';
  for (let v = min; v <= max + 1e-9; v += step) { const y = Math.round(yOf(v)) + 0.5; x.beginPath(); x.moveTo(L, y); x.lineTo(R, y); x.stroke(); x.fillText(fmt(v), L - 6, y + 4); }
  const n = labels.length; const bw = (R - L) / n;
  x.textAlign = 'center'; const every = Math.ceil(n / Math.max(1, Math.floor((R - L) / 60)));
  labels.forEach((lab, i) => { if (i % every === 0) x.fillText(String(lab).slice(0, 12), L + bw * (i + 0.5), B + 14); });
  if (type === 'bar') {
    const groupW = bw * 0.76, sw = groupW / series.length;
    series.forEach((s, si) => { x.fillStyle = PALETTE[si % PALETTE.length]; s.values.forEach((v, i) => { const bx = L + bw * i + (bw - groupW) / 2 + si * sw; const y0 = yOf(Math.max(0, v)), y1 = yOf(Math.min(0, v)); x.beginPath(); x.roundRect(bx + 1, y0, Math.max(1, sw - 2), Math.max(1, y1 - y0), [3, 3, 0, 0]); x.fill(); }); });
  } else {
    series.forEach((s, si) => {
      const col = PALETTE[si % PALETTE.length]; const pts = s.values.map((v, i) => [L + bw * (i + 0.5), yOf(v)]);
      if (type === 'area') { x.beginPath(); x.moveTo(pts[0][0], yOf(Math.max(min, 0))); pts.forEach(([px, py]) => x.lineTo(px, py)); x.lineTo(pts[pts.length - 1][0], yOf(Math.max(min, 0))); x.closePath(); x.fillStyle = col + '40'; x.fill(); }
      if (type !== 'scatter') { x.beginPath(); pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.strokeStyle = col; x.lineWidth = 2.2; x.lineJoin = 'round'; x.stroke(); }
      x.fillStyle = col; pts.forEach(([px, py]) => { x.beginPath(); x.arc(px, py, type === 'scatter' ? 4 : 2.8, 0, Math.PI * 2); x.fill(); });
    });
  }
}
function niceStep(raw) { const p = 10 ** Math.floor(Math.log10(raw || 1)); const n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
function fmt(v) { const a = Math.abs(v); if (a >= 1e9) return (v / 1e9).toFixed(1) + 'B'; if (a >= 1e6) return (v / 1e6).toFixed(1) + 'M'; if (a >= 1e4) return (v / 1e3).toFixed(0) + 'K'; return String(+v.toFixed(2)); }
