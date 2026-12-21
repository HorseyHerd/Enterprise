// Runs pitch tracking, pitch correction and key/tempo finding off the main thread.
import { trackPitch, psola, analyzeMusic, toMono, pitchHistogram } from './pitch.js';
import { detectKey } from './theory.js';

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'track') {
      const track = trackPitch(toMono(m.channels), m.sr, { onProgress: (p) => self.postMessage({ type: 'progress', id: m.id, p }) });
      const key = detectKey(pitchHistogram(track));
      self.postMessage({ type: 'done', id: m.id, track, key });
    } else if (m.type === 'tune') {
      const out = psola(m.channels, m.sr, m.track, m.corr);
      self.postMessage({ type: 'done', id: m.id, channels: out }, out.map((c) => c.buffer));
    } else if (m.type === 'analyze') {
      const r = analyzeMusic(toMono(m.channels), m.sr);
      self.postMessage({ type: 'done', id: m.id, key: detectKey(r.chroma), bpm: r.bpm, tempoConfidence: r.tempoConfidence });
    }
  } catch (err) { self.postMessage({ type: 'error', id: m.id, message: String(err?.message || err) }); }
};
