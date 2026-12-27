// The ground materials' ruled tiles on terrain versions 1 to 3 (docs/terrain/mat-stripes/README.md): sand's ripples (in its color and its height) and snow's sastrugi (in its height) blown up by the
// materials' coarser scales came back as evenly spaced stripes across Earth's deserts and every world's snow, in color and in the light (the tilt). Version 4's fix (MAT_RULED, its scale cut) is
// tests/planet-rivers-dunes.test.mjs's; elsewhere the ruled tiles' scales from k = 2 now come from a noise tile (MAT_COARSE_SUB), on by default (?matruled=0 draws them as before).
// The card's scale stack (gpu-terrain-materials.js matEval) is modeled on the processor with the tiles' own patterns (sand: a ripple, 15 to a tile, turned 0.4 rad; snow's height: a wave, 7 to a tile,
// turned 0.6 rad; dirt: a smooth fbm and blobs, Blender's mat_dirt in kind), and the stripes' regularity is the autocorrelation of the signal along the ground as a desert view's camera samples it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAT_SIZE, MAT_STYLE, MAT_COARSE_SUB, MAT_RULED, ruledMode, ruledFixWanted, MATERIAL_SURFACE } from '../src/flight/gpu-terrain-materials.js';

// ───────── the tiles (periodic over the tile, as the bake makes them) ─────────
const hash = (i, j, s = 0) => { let h = (i * 374761393 + j * 668265263 + s * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, y, P, s = 0) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), w = (a, b) => hash(((a % P) + P) % P, ((b % P) + P) % P, s);
  return (w(i, j) * (1 - sx) + w(i + 1, j) * sx) * (1 - sy) + (w(i, j + 1) * (1 - sx) + w(i + 1, j + 1) * sx) * sy; };
const fbm = (u, v, base, oct, gain, s) => { let t = 0, a = 1, n = 0; for (let o = 0; o < oct; o++) { const P = base << o; t += a * vnoise(u * P, v * P, P, s + o); n += a; a *= gain; } return t / n; };
const N = MAT_SIZE;
/** A ruled tile's wave, 0 to 1: `waves` to the tile along a line turned `turn` rad, its phase pushed by a noise (Blender's wave with distortion). */
function wave01(waves, turn) {
  const T = new Float32Array(N * N), c = Math.cos(turn), s = Math.sin(turn);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, rx = c * u - s * v, fb = 0.65 * vnoise(u * 12, v * 12, 12) + 0.35 * vnoise(u * 24, v * 24, 24);
    T[y * N + x] = 0.5 + 0.5 * Math.sin(rx * waves * 2 * Math.PI + 3 * (fb * 2 - 1));
  }
  return T;
}
const field = (fn) => { const T = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) T[y * N + x] = fn(x / N, y / N, y * N + x); return T; };
// sand (mat_sand): its color half the ripple, half a fine grain that averages out here; its height half the ripple and a slow fbm. Snow (mat_snow): its color an fbm (no line), its height mostly a slow
// fbm with a quarter of a wave. The brightness ratio's spread as the baked tiles' (tools/mat-check.mjs's tiles through the bake's seamless blend): sand 0.14 at the tile's size, dirt 0.08, 0.04 at its 32nd.
const SANDW = wave01(15, 0.4), SNOWW = wave01(11, 0.6);
const sandBright = field((u, v, i) => 0.4 + 0.2 * SANDW[i]), sandHeight = field((u, v, i) => 0.5 * SANDW[i] + 0.3 * fbm(u, v, 2, 3, 0.5, 5));
const snowBright = field((u, v) => 0.8 + 0.05 * (fbm(u, v, 6, 4, 0.5, 11) - 0.5)), snowHeight = field((u, v, i) => 0.6 * fbm(u, v, 6, 4, 0.5, 11) + 0.25 * SNOWW[i]);
/** Dirt's tile in kind (mat_dirt): a slow fbm and a fine one, blobs round 24 points a tile (no line, no cell wall). */
function dirtTile() {
  const pts = Array.from({ length: 24 }, (_, k) => [hash(k, 1, 7), hash(k, 2, 7)]);
  return field((u, v) => {
    let d = 9; for (const [px, py] of pts) { const dx = ((u - px + 1.5) % 1) - 0.5, dy = ((v - py + 1.5) % 1) - 0.5; d = Math.min(d, Math.hypot(dx, dy)); }
    const blob = Math.max(0, 1 - d / 0.11);
    return 0.5 + DIRT_A * (fbm(u, v, 16, 4, 0.55, 3) - 0.5) + DIRT_B * (fbm(u, v, 64, 3, 0.6, 9) - 0.5) + DIRT_C * blob * blob;
  });
}
const DIRT_A = 0.25, DIRT_B = 0.2, DIRT_C = 0.03;
/** A tile's mips (box) and, for a height tile, its gradient's (half the central difference a texel, as COMPOSE makes it, then mipped). */
function mips(T) { const out = [{ n: N, a: T }]; for (let n = N >> 1; n >= 1; n >>= 1) { const p = out[out.length - 1].a, m = n * 2, a = new Float32Array(n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) a[y * n + x] = 0.25 * (p[2 * y * m + 2 * x] + p[2 * y * m + 2 * x + 1] + p[(2 * y + 1) * m + 2 * x] + p[(2 * y + 1) * m + 2 * x + 1]); out.push({ n, a }); } return out; }
const gradX = (T) => { const G = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) G[y * N + x] = 0.5 * (T[y * N + ((x + 1) & (N - 1))] - T[y * N + ((x - 1) & (N - 1))]); return G; };
const gradY = (T) => { const G = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) G[y * N + x] = 0.5 * (T[((y + 1) & (N - 1)) * N + x] - T[((y - 1) & (N - 1)) * N + x]); return G; };
function lodAt(M, u, v, lod) {
  const L = Math.max(0, Math.min(M.length - 1, lod)), l0 = Math.floor(L), l1 = Math.min(M.length - 1, l0 + 1), f = L - l0;
  const at = ({ n, a }) => { const x = u * n - 0.5, y = v * n - 0.5, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, g = (p, q) => a[(((q % n) + n) % n) * n + (((p % n) + n) % n)];
    return (g(i, j) * (1 - fx) + g(i + 1, j) * fx) * (1 - fy) + (g(i, j + 1) * (1 - fx) + g(i + 1, j + 1) * fx) * fy; };
  return at(M[l0]) * (1 - f) + at(M[l1]) * f;
}
/** A material's model: its brightness tile, its height tile and gradient, their means. */
const mat = (bright, height) => { const B = mips(bright), H = mips(height), GX = mips(gradX(height)), GY = mips(gradY(height)); return { B, H, GX, GY, bm: B[B.length - 1].a[0], hm: H[H.length - 1].a[0] }; };
const MS = [null, [2, 1, -1, 2], [3, 2, -2, 3], [4, 3, -3, 4], [5, 2, -2, 5]]; // (matEval's turns, column-major as GLSL's mat2(a, b, c, d))

/**
 * matEval's stack at ground points d meters out along a heading (camera hC m up, a pixel dth rad), for one material: { c: the color's ratio to the tile's mean, t: the tilt along the heading (the gradient's
 * share a texel the light sees) }. mode: ruledMode's (0 every scale from the tile, as before; 1 version 4's cut, the finer two; 2 from k = 2 the substitute `sub`'s brightness and height at `amp`).
 */
function stack(own, sub, amp, S, mode, d, hC, dth, head) {
  const fa = d * dth, fl = (d * d / hC) * dth, foot = Math.sqrt(fa * fl), ch = Math.cos(head), sh = Math.sin(head), x = d * ch, y = d * sh;
  const lod0 = Math.log2(Math.max(fa, fl) / S * N);
  let c = Math.pow((lodAt(own.B, x / S, y / S, lod0) + 0.02) / (own.bm + 0.02), 1.25);
  let t = (lodAt(own.GX, x / S, y / S, lod0) * ch + lodAt(own.GY, x / S, y / S, lod0) * sh);
  for (let k = 1; k <= 4; k++) {
    if (mode === 1 && k > 1) break; // (version 4's cut: the finer two scales only)
    const sk = mode === 2 && k >= 2, M = sk ? sub : own, kk = sk ? amp : 1;
    const sc = (1 / S) * 0.0625 ** k, [a, b, cc, e] = MS[k], det = a * e - b * cc, u = a * x * sc + cc * y * sc + 0.37 * k, v = b * x * sc + e * y * sc + 0.61 - 0.11 * k;
    const lod = Math.log2(Math.max(foot * sc * Math.sqrt(det) * N, 1e-6)) + 0.5;
    if (lod > 7.5) continue;
    c *= Math.pow(Math.pow((lodAt(M.B, u, v, lod) + 0.02) / (M.bm + 0.02), kk), 0.9);
    if (lod < 4.5) {
      const gx = lodAt(M.GX, u, v, lod), gy = lodAt(M.GY, u, v, lod), wx = a * gx + b * gy, wy = cc * gx + e * gy; // (transpose(M) * g: the tile's gradient back on the ground's axes)
      t += (wx * ch + wy * sh) * 0.35 * kk * 0.8 ** k;
    }
  }
  return { c, t };
}
/** The stripes' regularity in a signal: the autocorrelation's highest peak past its first dip below zero (1: a ruled pattern, 0: none), and its spread. (planet-rivers-dunes.test.mjs's.) */
function regularity(sig) {
  const n = sig.length, m = sig.reduce((p, q) => p + q, 0) / n, x = sig.map((v) => v - m), v0 = x.reduce((p, q) => p + q * q, 0);
  if (v0 < 1e-12) return { r: 0, sd: 0 };
  let best = 0, dip = false;
  for (let L = 1; L < n / 3; L++) { let s = 0; for (let i = 0; i + L < n; i++) s += x[i] * x[i + L]; const r = (s / v0) * (n / (n - L)); if (r < 0) dip = true; else if (dip && r > best) best = r; }
  return { r: best, sd: Math.sqrt(v0 / n) };
}
/** The share of a signal's variance in its strongest narrow band (three bins of its windowed spectrum, wavelengths under a quarter of its length): a ruled pattern puts most of it in one. */
function peakShare(sig) {
  const n = sig.length, m = sig.reduce((p, q) => p + q, 0) / n, x = sig.map((v, i) => (v - m) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)))), P = [];
  for (let f = 0; f <= n / 2; f++) { let re = 0, im = 0; for (let i = 0; i < n; i++) { const a = (2 * Math.PI * f * i) / n; re += x[i] * Math.cos(a); im -= x[i] * Math.sin(a); } P.push(re * re + im * im); }
  let tot = 0, best = 0; for (let f = 4; f < P.length; f++) tot += P[f];
  for (let f = 5; f < P.length - 1; f++) best = Math.max(best, P[f - 1] + P[f] + P[f + 1]);
  return tot > 0 ? best / tot : 0;
}

const sand = mat(sandBright, sandHeight), snow = mat(snowBright, snowHeight), dirtT = dirtTile(), dirt = mat(dirtT, dirtT);
/**
 * Along 12 headings, a view's ground (far: 2 to 14 km out from 1,500 m up, every 15 m; near: 150 m to 2 km from 300 m up, every 2 m), one signal (c: color, t: tilt): its stripe measures before
 * (?matruled=0), after, on dirt's own ground (a noise tile at every scale, as every material that is no ruled tile draws: the repeats the lattice of tiles leaves anyway), and with the finer two
 * scales alone (version 4's cut: the ripples to about a meter, kept on purpose).
 */
function survey(own, name, which, far) {
  const { amp } = MAT_COARSE_SUB[name], S = MAT_STYLE[name].S, [d0, d1, step, hC] = far ? [2000, 14000, 15, 1500] : [150, 2000, 2, 300], rows = [];
  for (let h = 0; h < 12; h++) {
    const head = (h * Math.PI) / 12, sig = (M, mode, k) => { const out = []; for (let d = d0; d < d1; d += step) out.push(stack(M, dirt, k, S, mode, d, hC, 0.7 / 180, head)[which]); const g = regularity(out); return { r: g.r, sd: g.sd, p: peakShare(out) }; };
    rows.push({ head, before: sig(own, 0, amp), after: sig(own, 2, amp), dirt: sig(dirt, 0, 1), fine: sig(own, 1, amp) });
  }
  return rows;
}
const say = (rows) => rows.map((r) => `${r.head.toFixed(2)}: band ${r.before.p.toFixed(2)} -> ${r.after.p.toFixed(2)} (dirt ${r.dirt.p.toFixed(2)}), autocorrelation ${r.before.r.toFixed(2)} -> ${r.after.r.toFixed(2)} (dirt ${r.dirt.r.toFixed(2)}), sd ${r.before.sd.toFixed(3)} -> ${r.after.sd.toFixed(3)}`).join('; ');
const median = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];
/** Before: ruled, well over dirt's ground; after: no more regular than dirt's ground along any heading. */
function stripesGone(rows, what) {
  const md = (k, w) => median(rows.map((r) => r[w][k]));
  assert.ok(md('p', 'before') > md('p', 'dirt') + 0.2 && md('r', 'before') > md('r', 'dirt') + 0.15, `${what}: the old stack's stripes: ${say(rows)}`);
  assert.ok(rows.every((r) => r.after.p <= r.dirt.p + 0.05 && r.after.r <= r.dirt.r + 0.05), `${what}: after, as regular as dirt's ground at most: ${say(rows)}`);
}

test('versions 1 to 3: the fix is on by default, ?matruled=0 draws as before, version 4 keeps its own cut', () => {
  assert.equal(ruledFixWanted(''), true);
  assert.equal(ruledFixWanted('?skipmenu=1&matruled=0'), false);
  assert.equal(ruledMode(false, ''), 2, 'versions 1 to 3 (no climate in the map): the noise tile\'s coarse scales');
  assert.equal(ruledMode(true, ''), 1, 'version 4\'s generated ground: its own cut, unchanged');
  assert.equal(ruledMode(true, '?matruled=0'), 1, 'the flag leaves version 4 alone');
  assert.equal(ruledMode(false, '?matruled=0'), 0);
  for (const n of MAT_RULED) { const s = MAT_COARSE_SUB[n]; assert.ok(s && !MAT_RULED.has(s.src) && s.amp > 0 && s.amp <= 1, `${n}: a substitute that is no ruled tile`); }
  assert.match(MATERIAL_SURFACE, /int mode = int\(uMatK\.w \+ 0\.5\)/, 'the card reads the mode from uMatK.w');
});

test('sand on versions 1 to 3: no ruled stripes in its color or its tilt far off, the large-scale variation kept', () => {
  const col = survey(sand, 'sand', 'c', true), tilt = survey(sand, 'sand', 't', true);
  stripesGone(col, 'sand\'s color'); stripesGone(tilt, 'sand\'s tilt');
  // (not flat: the coarse scales still vary the color several percent far off, about half the old swing; version 4's cut leaves under 2%)
  assert.ok(col.every((r) => r.after.sd > 0.03) && median(col.map((r) => r.after.sd)) < 0.7 * median(col.map((r) => r.before.sd)), `the color's large-scale variation kept: ${say(col)}`);
});

// (near, the finer two scales' ripples, a meter and less, are kept on purpose (as version 4 keeps them): what the coarse scales add must be no more regular than dirt's ground or those ripples alone)
const nearOk = (r) => r.after.p <= Math.max(r.dirt.p, r.fine.p) + 0.05 && r.after.r <= Math.max(r.dirt.r, r.fine.r) + 0.05;
test('sand near: its coarse scales no more regular than dirt\'s ground', () => {
  for (const which of ['c', 't']) { const rows = survey(sand, 'sand', which, false); assert.ok(rows.every(nearOk), `${which}: ${say(rows)}`); }
});

test('snow on versions 1 to 3: no ruled bands of light and shade from its sastrugi, the tilt\'s variation kept', () => {
  const far = survey(snow, 'snow', 't', true), near = survey(snow, 'snow', 't', false);
  stripesGone(far, 'snow\'s tilt');
  assert.ok(near.every(nearOk), `snow near: ${say(near)}`);
  assert.ok(far.every((r) => r.after.sd > 0.15 * r.before.sd), `the tilt's variation kept: ${say(far)}`);
});
