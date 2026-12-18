// Numbers to listen with: what a rendered scene of the city's sound is, measured (the tool tools/city-sound-render.mjs prints them and holds the scenes to them; tests/city-sound.test.mjs
// checks the measures themselves on made-up signals). Pure, on Float32Arrays.

/** Peak, RMS (dBFS), DC offset, the share of samples at the ceiling. */
export function levels(x) {
  let pk = 0, s = 0, sum = 0, hot = 0; const n = x.length;
  for (let i = 0; i < n; i++) { const a = Math.abs(x[i]); if (a > pk) pk = a; s += x[i] * x[i]; sum += x[i]; if (a >= 0.999) hot++; }
  const rms = Math.sqrt(s / n);
  return { peak: pk, peakDb: 20 * Math.log10(pk + 1e-12), rms, rmsDb: 20 * Math.log10(rms + 1e-12), dc: sum / n, clipped: hot / n };
}
/** In-place radix-2 FFT of re, im (length a power of two). */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } }
  }
}
/** The average power spectrum (Hann windows of N, hop N/2): Float64Array of N/2 bins, bin k at k*sr/N Hz. */
export function spectrum(x, N = 4096) {
  const P = new Float64Array(N / 2), re = new Float64Array(N), im = new Float64Array(N), w = new Float64Array(N); let frames = 0;
  for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  for (let o = 0; o + N <= x.length; o += N / 2) { for (let i = 0; i < N; i++) { re[i] = x[o + i] * w[i]; im[i] = 0; } fft(re, im); for (let k = 0; k < N / 2; k++) P[k] += re[k] * re[k] + im[k] * im[k]; frames++; }
  if (frames) for (let k = 0; k < P.length; k++) P[k] /= frames;
  return P;
}
/**
 * How tonal a signal is: the strongest bin's power against the average of the bins round it (±40, leaving out ±3), in dB, over bins above `from` Hz that carry at least a ten-thousandth of the total.
 * A pure tone is 40 dB and more; noise, however shaped, 10 to 15. Returns { db, hz }.
 */
export function tonality(P, sr, N = 4096, from = 50) {
  let total = 0; for (let k = 0; k < P.length; k++) total += P[k];
  let best = { db: -Infinity, hz: 0 };
  for (let k = Math.ceil((from * N) / sr) + 40; k < P.length - 40; k++) {
    if (P[k] < total * 1e-4 || P[k] < P[k - 1] || P[k] < P[k + 1]) continue;
    let s = 0, n = 0; for (let j = k - 40; j <= k + 40; j++) { if (Math.abs(j - k) <= 3) continue; s += P[j]; n++; }
    const db = 10 * Math.log10(P[k] / (s / n + 1e-30)); if (db > best.db) best = { db, hz: (k * sr) / N };
  }
  return best;
}
/** The energy in a band (Hz) as a share of the total (0..1). */
export function bandShare(P, sr, lo, hi, N = 4096) { let t = 0, b = 0; for (let k = 0; k < P.length; k++) { t += P[k]; const f = (k * sr) / N; if (f >= lo && f < hi) b += P[k]; } return t ? b / t : 0; }
/**
 * Clicks: a jump between neighbouring samples far beyond what the signal's own recent motion explains (a discontinuity in a gain or a node switched on mid-wave). Counts samples where
 * |x[i]-x[i-1]| exceeds `k` times the RMS of the differences in the 1024 before, and `floor` absolute. Returns { count, worst (x the local RMS) }.
 */
export function clicks(x, k = 12, floor = 0.02) {
  let count = 0, worst = 0, ss = 0; const W = 1024, q = new Float32Array(W);
  for (let i = 1; i < x.length; i++) {
    const d = x[i] - x[i - 1], loc = Math.sqrt(ss / W) + 1e-5;
    if (i > W && Math.abs(d) > floor && Math.abs(d) > k * loc) { count++; worst = Math.max(worst, Math.abs(d) / loc); }
    const j = i % W; ss += d * d - q[j] * q[j]; q[j] = d; if (ss < 0) ss = 0;
  }
  return { count, worst };
}
/** The short-term loudness (RMS dB of each `win` s) over a signal: for the shape of a scene (a descent grows, a pass-by swells). */
export function envelopeDb(x, sr, win = 1) { const n = Math.floor(sr * win), out = []; for (let o = 0; o + n <= x.length; o += n) { let s = 0; for (let i = 0; i < n; i++) s += x[o + i] * x[o + i]; out.push(20 * Math.log10(Math.sqrt(s / n) + 1e-12)); } return out; }
/** Mix two channels to mono. */
export const mono = (a, b) => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = 0.5 * (a[i] + (b ? b[i] : a[i])); return o; };
/** A windowed-sinc lowpass and decimation by `m` (to sr/m), cutoff at 0.9 of the new Nyquist. */
export function decimate(x, m = 2, taps = 63) {
  const h = new Float64Array(taps), c = (taps - 1) / 2, fc = 0.45 / m; let sum = 0;
  for (let i = 0; i < taps; i++) { const t = i - c, s = t === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t), w = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1)); h[i] = s * w; sum += h[i]; }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  const n = Math.floor(x.length / m), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { let a = 0; const o = i * m - c; for (let j = 0; j < taps; j++) { const k = o + j; if (k >= 0 && k < x.length) a += x[k] * h[j]; } out[i] = a; }
  return out;
}
/** A 16-bit PCM mono WAV file (Buffer) from a Float32Array. */
export function wavBytes(x, sr) {
  const n = x.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  return b;
}
