// Loudness measurement of rendered audio, in pure JS (no Web Audio): an ITU-R BS.1770 style integrated loudness
// (K-weighting, 400 ms blocks at 75% overlap, absolute gate -70 LUFS, relative gate -10 LU), reported as LUFS-eq
// (the tracks are stereo or mono floats at 48 kHz, which the K-weighting coefficients below are for), plus the
// "small speaker" readings (the same measure after a 60 Hz and a 150 Hz high-pass), the sample peak, the share of the
// energy below 100 Hz and between 100 and 300 Hz, and the spread of the short-term (3 s) loudness over the track.
// Used by tools/measure-audio.mjs and tests/levels.test.mjs.

export const SAMPLE_RATE = 48000;

/** Direct form I biquad over a Float32Array / Array, returns a new Float64Array. */
export function biquad(x, b, a) {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

/** The two K-weighting stages (BS.1770, 48 kHz): a high shelf (+4 dB above ~1.5 kHz) and a 38 Hz high-pass. */
export function kWeight(x) {
  const s1 = biquad(x, [1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]);
  return biquad(s1, [1, -2, 1], [1, -1.99004745483398, 0.99007225036621]);
}

/** A Butterworth high-pass (RBJ cookbook, Q = 1/sqrt 2), `order` of 2 (one biquad) or 4 (two). */
export function highpass(x, hz, order = 2, fs = SAMPLE_RATE) {
  const w = 2 * Math.PI * hz / fs, cs = Math.cos(w), al = Math.sin(w) / (2 * Math.SQRT1_2), a0 = 1 + al;
  const b = [(1 + cs) / 2 / a0, -(1 + cs) / a0, (1 + cs) / 2 / a0], a = [1, -2 * cs / a0, (1 - al) / a0];
  let y = biquad(x, b, a);
  for (let k = 2; k < order; k += 2) y = biquad(y, b, a);
  return y;
}

/** Mean square of each 400 ms block (hop 100 ms) of the K-weighted channels, summed over channels. */
function blockPowers(channels, fs, win = 0.4, hop = 0.1) {
  const n = channels[0].length, w = Math.round(win * fs), h = Math.round(hop * fs);
  const sq = channels.map((c) => { const k = kWeight(c), p = new Float64Array(k.length + 1); for (let i = 0; i < k.length; i++) p[i + 1] = p[i] + k[i] * k[i]; return p; });
  const out = [];
  for (let s = 0; s + w <= n; s += h) { let sum = 0; for (const p of sq) sum += (p[s + w] - p[s]) / w; out.push(sum); }
  return out;
}
const lufs = (p) => -0.691 + 10 * Math.log10(p);

/** Integrated loudness of the channels (arrays of samples), LUFS. -Infinity for silence. */
export function integrated(channels, fs = SAMPLE_RATE) {
  const pw = blockPowers(channels, fs).filter((p) => lufs(p) > -70);
  if (!pw.length) return -Infinity;
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const rel = lufs(mean(pw)) - 10;
  const gated = pw.filter((p) => lufs(p) > rel);
  return gated.length ? lufs(mean(gated)) : -Infinity;
}

/** Loudness after a high-pass: what a speaker that gives nothing below `hz` makes of it. */
export const integratedHP = (channels, hz, fs = SAMPLE_RATE) => integrated(channels.map((c) => highpass(c, hz, 4, fs)), fs);

/** Short-term loudness (3 s windows, hop 1 s) over the track, LUFS each. */
export function shortTerm(channels, fs = SAMPLE_RATE) {
  const out = [], w = 3 * fs, h = fs;
  for (let s = 0; s + w <= channels[0].length; s += h) out.push(integrated(channels.map((c) => c.subarray ? c.subarray(s, s + w) : c.slice(s, s + w)), fs));
  return out;
}

export const peakOf = (channels) => { let m = 0; for (const c of channels) for (let i = 0; i < c.length; i++) { const v = Math.abs(c[i]); if (v > m) m = v; } return m; };
export const dB = (x) => 20 * Math.log10(Math.max(x, 1e-12));

/** In-place radix-2 FFT. */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

/** Welch power spectrum (Hann, 8192 points, half overlap), summed over channels: { hz(bin), p[] }. */
export function spectrum(channels, fs = SAMPLE_RATE, N = 8192) {
  const p = new Float64Array(N / 2), win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
  const re = new Float64Array(N), im = new Float64Array(N);
  for (const c of channels) for (let s = 0; s + N <= c.length; s += N / 2) {
    for (let i = 0; i < N; i++) { re[i] = c[s + i] * win[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < N / 2; k++) p[k] += re[k] * re[k] + im[k] * im[k];
  }
  return { binHz: fs / N, p };
}
/** The share (0..1) of the energy between lo and hi Hz. */
export function share(spec, lo, hi) {
  let a = 0, t = 0;
  for (let k = 1; k < spec.p.length; k++) { const f = k * spec.binHz; if (f < 20) continue; t += spec.p[k]; if (f >= lo && f < hi) a += spec.p[k]; }
  return t ? a / t : 0;
}

/** Everything the levels table is made from, for stereo/mono float channels. `skip` seconds of fade-in are left out. */
export function analyze(channels, { fs = SAMPLE_RATE, skip = 4 } = {}) {
  const ch = channels.map((c) => c.subarray(Math.round(skip * fs)));
  const st = shortTerm(ch, fs).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const q = (f) => st.length ? st[Math.min(st.length - 1, Math.floor(f * st.length))] : -Infinity;
  const spec = spectrum(ch, fs);
  return {
    lufs: integrated(ch, fs),
    lufs60: integratedHP(ch, 60, fs),
    lufs150: integratedHP(ch, 150, fs),
    peakDb: dB(peakOf(channels)),
    below100: share(spec, 0, 100),
    mid100_300: share(spec, 100, 300),
    above300: share(spec, 300, fs),
    swing: q(0.95) - q(0.05), // how far the 3 s loudness wanders (LU, 5th to 95th percentile)
  };
}
