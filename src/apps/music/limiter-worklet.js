// Look-ahead peak limiter for Enterprise Music's master output (runs on the audio thread).
// The signal is delayed by a few milliseconds so the gain can come down smoothly *before* a peak arrives:
// required gain → sliding minimum over the look-ahead → instant attack / smooth release → box filter.
// The box filter turns each gain drop into a ramp of exactly the look-ahead length, which guarantees the
// delayed peak never passes the ceiling, without the distortion of clipping.
class EnterpriseLimiter extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options?.processorOptions || {};
    this.ceiling = o.ceiling ?? 0.89; // about -1 dBFS, leaves room for MP3/AAC encoding
    this.L = Math.max(16, Math.round(sampleRate * (o.lookahead ?? 0.005)));
    this.rel = Math.exp(-1 / (sampleRate * (o.release ?? 0.08)));
    const L = this.L;
    this.delay = [new Float32Array(L), new Float32Array(L)]; this.dpos = 0; // audio delay line (L - 1 samples used)
    this.mins = new Float64Array(L); this.minIdx = new Int32Array(L); this.qHead = 0; this.qLen = 0; this.n = 0; // monotonic deque for the sliding minimum
    this.box = new Float64Array(L); this.bpos = 0; this.bsum = L; this.box.fill(1); // running average of the smoothed gain
    this.s = 1; this.idle = 0;
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0]; if (!out || !out.length) return true;
    const L = this.L, ceil = this.ceiling, rel = this.rel; const frames = out[0].length;
    const inL = inp && inp[0], inR = inp && (inp[1] || inp[0]);
    this.idle = inL ? 0 : this.idle + frames;
    for (let i = 0; i < frames; i++) {
      const l = inL ? inL[i] : 0, r = inR ? inR[i] : 0;
      const p = Math.max(Math.abs(l), Math.abs(r)); const need = p > ceil ? ceil / p : 1;
      // sliding minimum of `need` over the last L samples
      const n = this.n++;
      while (this.qLen && this.mins[(this.qHead + this.qLen - 1) % L] >= need) this.qLen--;
      const tail = (this.qHead + this.qLen) % L; this.mins[tail] = need; this.minIdx[tail] = n; this.qLen++;
      while (this.minIdx[this.qHead] <= n - L) { this.qHead = (this.qHead + 1) % L; this.qLen--; }
      const h = this.mins[this.qHead];
      // instant attack, exponential release (never above h)
      this.s = h < this.s ? h : h + (this.s - h) * rel;
      // box filter over L samples
      this.bsum += this.s - this.box[this.bpos]; this.box[this.bpos] = this.s; this.bpos = (this.bpos + 1) % L;
      const g = Math.min(1, this.bsum / L);
      // delay the audio by L - 1 samples
      const dl = this.delay[0], dr = this.delay[1]; const j = this.dpos;
      const yl = dl[j], yr = dr[j]; dl[j] = l; dr[j] = r; this.dpos = (j + 1) % (L - 1);
      out[0][i] = yl * g; if (out[1]) out[1][i] = yr * g;
    }
    return this.idle < L + 256; // stay alive while connected, then flush the delay line and let the node go
  }
}
registerProcessor('enterprise-limiter', EnterpriseLimiter);
