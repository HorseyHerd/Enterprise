// Server-Sent Events reader for streaming AI responses.
export async function* readSSE(response, signal) {
  if (!response.body) { const t = await response.text(); yield* t.split('\n').filter((l) => l.startsWith('data:')).map((l) => ({ event: 'message', data: l.slice(5).trim() })); return; }
  const reader = response.body.getReader(); const dec = new TextDecoder();
  let buf = '';
  try {
    while (true) {
      if (signal?.aborted) { reader.cancel().catch(() => { }); throw new DOMException('Aborted', 'AbortError'); }
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.search(/\r?\n\r?\n/)) >= 0) {
        const chunk = buf.slice(0, idx); buf = buf.slice(idx).replace(/^\r?\n\r?\n/, '');
        let event = 'message', data = [];
        for (const line of chunk.split(/\r?\n/)) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
        }
        if (data.length) yield { event, data: data.join('\n') };
      }
    }
    if (buf.trim()) { const d = buf.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n'); if (d) yield { event: 'message', data: d }; }
  } finally { try { reader.releaseLock(); } catch { } }
}

export async function errorFrom(res, provider) {
  let detail = '';
  try { const j = await res.json(); detail = j.error?.message || j.error?.status || j.message || j.detail || JSON.stringify(j).slice(0, 300); }
  catch { try { detail = (await res.text()).slice(0, 300); } catch { } }
  const hint = res.status === 401 || res.status === 403 ? ' Check your API key in Settings → AI models & keys.' : res.status === 429 ? ' You hit a rate limit or ran out of credits.' : res.status === 404 ? ' The model name may be wrong.' : '';
  const err = new Error(`${provider} error ${res.status}: ${detail || res.statusText}.${hint}`);
  err.status = res.status; err.retryAfter = retryAfterMs(res.headers);
  return err;
}

/** The server's requested wait before retrying, in ms (Retry-After as seconds or a date, or retry-after-ms). */
function retryAfterMs(headers) {
  try {
    const ms = +headers.get('retry-after-ms'); if (ms > 0) return ms;
    const v = headers.get('retry-after'); if (!v) return 0;
    if (/^\d+(\.\d+)?$/.test(v.trim())) return +v * 1000;
    const t = Date.parse(v); return t > Date.now() ? t - Date.now() : 0;
  } catch { return 0; }
}
