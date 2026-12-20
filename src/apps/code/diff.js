// Line diff for showing AI code changes before you approve them.
import { h } from '../../core/dom.js';

/** Returns [{t:'=', a, b, line} | {t:'-', line} | {t:'+', line}] */
export function lineDiff(oldText, newText) {
  const a = oldText.split('\n'), b = newText.split('\n');
  if (a.length * b.length > 4e6) return [...a.map((line) => ({ t: '-', line })), ...b.map((line) => ({ t: '+', line }))];
  // trim common prefix/suffix
  let pre = 0; while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0; while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const A = a.slice(pre, a.length - suf), B = b.slice(pre, b.length - suf);
  const n = A.length, m = B.length; const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = a.slice(0, pre).map((line) => ({ t: '=', line }));
  let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { out.push({ t: '=', line: A[i] }); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: '-', line: A[i++] }); else out.push({ t: '+', line: B[j++] }); }
  while (i < n) out.push({ t: '-', line: A[i++] }); while (j < m) out.push({ t: '+', line: B[j++] });
  out.push(...a.slice(a.length - suf).map((line) => ({ t: '=', line })));
  return out;
}

export function renderDiff(diff, title) {
  const added = diff.filter((d) => d.t === '+').length, removed = diff.filter((d) => d.t === '-').length;
  const rows = []; let lastShown = -10;
  diff.forEach((d, idx) => {
    const near = diff.slice(Math.max(0, idx - 2), idx + 3).some((x) => x.t !== '=');
    if (d.t !== '=' || near) { if (idx - lastShown > 1 && rows.length) rows.push(h('div.diff-gap', '⋯')); rows.push(h('div', { class: 'diff-line ' + (d.t === '+' ? 'add' : d.t === '-' ? 'del' : '') }, h('span.diff-sign', d.t === '=' ? ' ' : d.t), d.line || ' ')); lastShown = idx; }
  });
  return h('div.diff', h('div.diff-head', h('span', title || ''), h('span.diff-add', '+' + added), h('span.diff-del', '−' + removed)), h('div.diff-body', rows.length ? rows : h('div.diff-line', 'No changes')));
}
