// The sea as the eye sees it, a pixel at a time: the waves of sea.js (the swell's grids and the wind's spectrum, through
// sea-field.js) near the eye, the same sea by its statistics out to the horizon, and from orbit the same light again on
// the world's ball (render.js sphereFill reads seaFar and cloudSheet from here). The light is water's own, as far as a
// pixel can show it:
// - Fresnel's reflectance for water's index (1.33), averaged over the slopes a pixel can't show (a rough sea seen at a
//   slant shows the faces tilted toward the eye: they reflect less, and a higher sky): a fiftieth straight down, most
//   of the sky near the horizon;
// - the sky reflected (the same sky drawn above the horizon, at the height the reflection looks up to, and the world's
//   clouds in it);
// - the water's own color, the light it sends back up: deep water's navy (its absorption and scattering, Pope and Fry's
//   pure water's with a clear ocean's), and where the water is shallow the floor seen through it, each color taken out
//   by the water on the way down and back (red first, so sand under a few meters turns turquoise and under thirty the
//   floor is gone): turquoise only over a shallow floor, whatever the map paints;
// - sunlight through a thin crest, seen toward the sun: an emerald glow (the spec's subsurface scattering);
// - the sun's glint: Cox and Munk's spread of slopes for the wind, less what the pixel already shows of them (the
//   spectrum's own slopes), so the glint is a soft column that narrows toward the horizon under the sun, broken up by
//   the waves near the eye and smooth far off; its light many times a white wall's, shown by its logarithm (as the eye
//   and film take a glare) so it fades from its core to its edges and never stands as a block of white;
// - foam where crests fold (the spectrum's Jacobian, lingering as real foam does) and the surf over the reef, the
//   long streaks a stronger wind draws out along itself; whitecaps too small to see from afar as the brightening they
//   make;
// - the world's clouds as a sheet 2 km up (its map's, the fair-weather cumulus of its trade winds, Blackwater's storm
//   standing up to 10 km): under you from above, over you and banked on the horizon from below, mirrored in the water,
//   their shadows on it; a craft's shadow on the water taking only the sunlight's share the water's body sends back;
// - the air between: Koschmieder's haze, thinning with height (its haze an aerosol's, 1.2 km thick), toward the sky's own
//   color at the horizon there, so the far sea becomes the horizon's sky and there's no hard line; from high up its rim,
//   as the ball's.
// Near the eye each ray is marched over the waves (from the top of the highest crest down, a step at a time, as far as
// a crest still stands a pixel tall), so a near crest hides the water behind it; past that, the sea's mean level, a
// sphere, intersected exactly. The march goes a ray to each of the picture's 320 × 180 pixels at any render scale, and
// each of those cells is shaded once (at a finer scale its pixels share the color, each with its own depth, so the
// shore and a crest's edge are the finer scale's); the far sea, with no wave a pixel could show, once a block of two by
// two cells; the clouds' shadows and reflections, which change slowly across the picture, once a block too.
// After Codex's damian-helm preview (proposals/damian-helm/coast.frag): its march over the near crests, its depth color
// and shallow floor, Fresnel sky, glint, shore and crest foam, wind-drawn streaks, haze, cloud banks, here on the
// processor into the game's own picture and depth, filtered by what a pixel can show.
import { SeaField } from './sea-field.js';
import { anchorFor, planeXY, phaseNow, coxMunk, whitecapCover, beltWind, trainFade, anchorHs, deanDepth, seaMaskOf, WATER } from './sea.js';
import { stormWeight, coastFrame, hasCoast, damianDepthM, BLACKWATER } from './coast.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { lookOfAny } from '../render/looks.js';
import { hash } from '../render/gfx.js';
import { dustOf, aureoleK, silverAt } from '../render/scatter.js';
import { sunSoft, coneFalloff, rangeFalloff, SEA_LAMP } from './lighting.js';

const TAU = Math.PI * 2;
/** How high the clouds of a world with seas stand (m): one sheet, its bases and tops together. */
export const CLOUD_H = 2000;
/** Blackwater's storm: its cloud's base and its towers' tops (m), and the reach of its core (m, semi-axes). */
const STORM = { base: 700, top: 10500, ax: 15000, ay: 12500 };

// ───────── water's light ─────────
/** Fresnel's reflectance of water (n 1.33) for unpolarized light, by the cosine of the angle of incidence: a table. */
const FRES_N = 1024;
export const FRES = Float32Array.from({ length: FRES_N + 2 }, (_, i) => {
  const c = Math.min(1, i / FRES_N), n = WATER.n, s2 = (1 - c * c) / (n * n), ct = Math.sqrt(Math.max(0, 1 - s2));
  const rs = (c - n * ct) / (c + n * ct), rp = (n * c - ct) / (n * c + ct);
  return c === 0 ? 1 : 0.5 * (rs * rs + rp * rp);
});
/** Water's reflectance at the cosine c of the angle of incidence (0..1): 0.0201 straight on, 1 at grazing. */
export function fresnel(c) {
  if (!(c > 0)) return 1;
  if (c >= 1) return FRES[FRES_N];
  const f = c * FRES_N, i = f | 0;
  return FRES[i] + (FRES[i + 1] - FRES[i]) * (f - i);
}
/**
 * Smith's masking for a sea whose slopes spread as Cox and Munk's (Beckmann's, roughness al): the share of the facets
 * seen at cosine c from the vertical that aren't hidden behind others (Walter's fit).
 */
function smith(c, al) {
  const nu = c / (Math.sqrt(Math.max(1e-6, 1 - c * c)) * al);
  if (nu >= 1.6) return 1;
  return 1 / (1 + (1 - 1.259 * nu + 0.396 * nu * nu) / (3.535 * nu + 2.181 * nu * nu));
}
/** The sun's own color in its glint (a little warm). */
const SUN_C = [255, 246, 228];
/**
 * The sun's color by how high it stands (the sine of its height, in 256 steps): reddened through the air it shines
 * through (the path's length about 1 / (sin h + 0.025) air masses; each air mass takes 3% of red, 6% of green, 13% of
 * blue, as Rayleigh's scattering and a little haze do), its brightest channel kept at the white sun's and its color
 * half way back to white (the eye takes the day's light as white: a low sun's glint warm, not dim).
 */
export const SUN_LOW = (() => {
  const T = new Float32Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const am = 1 / ((i + 0.5) / 255 + 0.025), c = [0, 1, 2].map((q) => SUN_C[q] * Math.exp(-[0.03, 0.06, 0.13][q] * am)), k = SUN_C[0] / Math.max(c[0], 1);
    // (and half way back toward white: the eye's own white balance under that light)
    for (let q = 0; q < 3; q++) T[i * 3 + q] = (c[q] * k + SUN_C[q]) / 2;
  }
  return T;
})();

/**
 * A rough sea's reflectance, by the cosine mu of the eye's angle to the (resolved) surface and the roughness sigma (the
 * root of the slope variance the pixel can't show): Fresnel's averaged over the facets the eye sees (each weighted by
 * its area seen from the eye: its cosine to the eye over its own up's), split into what they reflect of the sky and
 * what of the sea (a ray turned down off a facet tilted toward the eye meets the next wave), and how much higher the sky
 * they reflect is than a flat sea's would be. A table (48 cosines, finer toward grazing, × 24 roughnesses), worked out
 * once by a 12 × 12 Gauss-Hermite sum over the slopes, the first time it's asked for.
 */
export const RL_M = 48, RL_S = 24, RL_SMAX = 0.6;
let RL = null;
export function roughTable() {
  // (Gauss-Hermite nodes and weights for 12 points, for ∫ e^{-x²} f(x) dx)
  const X = [0.2453407083009, 0.7374737285454, 1.2340762153953, 1.7385377121166, 2.2549740020893, 2.7888060584281, 3.3478545673832, 3.9447640401156, 4.6036824495507, 5.3874808900112];
  const Wt = [0.4622436696006, 0.2866755053628, 0.1090172060200, 0.0248105208874, 0.0032437733422, 0.0002283386360, 0.0000078025565, 0.0000001086069, 0.0000000004399, 0.0000000000002];
  const xs = [], ws = [];
  for (let i = 0; i < X.length; i++) { xs.push(X[i], -X[i]); ws.push(Wt[i], Wt[i]); }
  const T = new Float32Array(RL_M * RL_S * 3);
  for (let a = 0; a < RL_M; a++) {
    const mu = Math.max(0.002, (a / (RL_M - 1)) ** 2), st = Math.sqrt(1 - mu * mu);
    for (let b = 0; b < RL_S; b++) {
      const sg = (b / (RL_S - 1)) * RL_SMAX, sa = sg / Math.SQRT2; // (each direction's spread: half the variance)
      let W = 0, Fs = 0, Fd = 0, Z = 0;
      for (let i = 0; i < xs.length; i++) for (let j = 0; j < xs.length; j++) {
        const zx = xs[i] * Math.SQRT2 * sa, zy = xs[j] * Math.SQRT2 * sa, nl = Math.sqrt(1 + zx * zx + zy * zy), mx = -zx / nl, my = -zy / nl, mz = 1 / nl;
        // the eye toward (st, 0, mu); the facet's cosine to it
        const c = st * mx + mu * mz;
        if (c <= 0) continue;
        const w = ws[i] * ws[j] * (c / mz), F = fresnel(c), rz = -mu + 2 * c * mz;
        W += w;
        if (rz > 0) { Fs += w * F; Z += w * F * rz; } else Fd += w * F;
      }
      const o = (a * RL_S + b) * 3;
      T[o] = W > 0 ? Fs / W : fresnel(mu); T[o + 1] = W > 0 ? Fd / W : 0; T[o + 2] = Fs > 0 ? Z / Fs - mu : 0;
    }
  }
  return T;
}
/** The rough sea's reflectance at mu, sigma (roughTable's, bilinear): into out [sky's share, sea's share, how much higher]. */
export function roughRefl(mu, sigma, out) {
  RL ??= roughTable();
  let fa = Math.sqrt(mu > 0.002 ? (mu < 1 ? mu : 1) : 0.002) * (RL_M - 1), fb = (sigma > 0 ? (sigma < RL_SMAX ? sigma : RL_SMAX) : 0) / RL_SMAX * (RL_S - 1);
  let a = fa | 0, b = fb | 0;
  if (a > RL_M - 2) a = RL_M - 2;
  if (b > RL_S - 2) b = RL_S - 2;
  const u = fa - a, v = fb - b, o00 = (a * RL_S + b) * 3, o10 = o00 + RL_S * 3, o01 = o00 + 3, o11 = o10 + 3, T = RL;
  for (let q = 0; q < 3; q++) out[q] = (T[o00 + q] * (1 - u) + T[o10 + q] * u) * (1 - v) + (T[o01 + q] * (1 - u) + T[o11 + q] * u) * v;
  return out;
}

// ───────── the water's own color ─────────
/**
 * Deep water's own color (what its body sends back up, the sun straight overhead, in the picture's units: 255 a white
 * wall in full sun): pure water's absorption with a clear ocean's scattering (R∞ about 0.001, 0.016, 0.14 of the light,
 * by one exposure for the picture).
 */
export const DEEP = [7, 30, 84];
/** Deep water's own color (no floor to see): into out; returns 0 (none of it the floor's). */
const deepBody = (out) => { out[0] = DEEP[0]; out[1] = DEEP[1]; out[2] = DEEP[2]; return 0; };
/** How bright a floor shows through the water (the light into the water and back out of it, one exposure). */
const KAPPA = 1.25;
/** The floor's colors (albedo): coral sand, and the darker rock and weed in patches on it. */
const SAND = [0.66, 0.62, 0.5], ROCK = [0.2, 0.26, 0.2];
/**
 * The water's own color over a floor depthM deep, seen at cv and lit at cs (the cosines of the eye's and the sun's
 * rays once bent into the water): deep water's, and the floor through it, each color taken out on the way down and
 * back (Beer and Lambert, Kd per meter: red first). rock: how much of the floor is rock (0..1). Into out; returns how
 * much of it is the floor's (0..1, a shadow on the floor taking all of that).
 */
export function waterBody(depthM, cv, cs, rock, out) {
  if (!(depthM > 0.02)) depthM = 0.02;
  if (cv < 0.3) cv = 0.3;
  if (cs < 0.3) cs = 0.3;
  const path = depthM * (1 / cv + 1 / cs), K = WATER.Kd;
  let bed = 0, all = 0;
  for (let q = 0; q < 3; q++) {
    const T = expN(K[q] * path), A = SAND[q] + (ROCK[q] - SAND[q]) * rock, b = 255 * KAPPA * A * T;
    out[q] = DEEP[q] * (1 - T) + b; bed += b; all += out[q];
  }
  return all > 0 ? bed / all : 0;
}

/**
 * The clouds' finer billows: a table of value noise, 256 × 256 (a byte's steps), tiled, read in the map's own texels (so the same at
 * every distance, and the same wherever the map is read: the ball from orbit, the sea near).
 */
export const DETAIL_N = 256;
export const DETAIL = Float32Array.from({ length: DETAIL_N * DETAIL_N }, (_, k) => Math.floor(hash(k % DETAIL_N, (k / DETAIL_N) | 0, 977) * 256) / 255);
/** The cosine of the latitude of a texture row (how narrow a texel is east to west there). */
const COSLAT = Float32Array.from({ length: TEX_H + 1 }, (_, j) => Math.max(0.05, Math.cos(((Math.min(j, TEX_H - 1) / (TEX_H - 1)) - 0.5) * Math.PI)));
/** The billows' value noise at (x, y) detail cells: smooth between the table's values, tiled every DETAIL_N. */
function detail(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  let a = x - i, b = y - j;
  a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
  const i0 = i & (DETAIL_N - 1), i1 = (i + 1) & (DETAIL_N - 1), r0 = (j & (DETAIL_N - 1)) * DETAIL_N, r1 = ((j + 1) & (DETAIL_N - 1)) * DETAIL_N, D = DETAIL;
  const p = D[r0 + i0] + (D[r0 + i1] - D[r0 + i0]) * a, q = D[r1 + i0] + (D[r1 + i1] - D[r1 + i0]) * a;
  return p + (q - p) * b;
}
/**
 * The detail table's noise changing with time t as foam does (no drift: two layers of it, offset, each fading in as the
 * other fades out), for the lace of foam and surf: as the same place's noise in 3D would, at a third of its cost.
 */
function fade2(x, y, t) {
  const f = t - Math.floor(t), a = detail(x + Math.floor(t) * 17.3, y), b = detail(x + Math.floor(t + 1) * 17.3, y);
  return a + (b - a) * f * f * (3 - 2 * f);
}
/** How many of the billows' cells to a map texel, the first octave (each next one four times as many). */
export const DETAIL_K = DETAIL_N / TEX_W;

/**
 * How much cloud the map has at a point (0..1): its clouds between its texels (fu, fv: texels, the drift already
 * added), and finer billows on them as near as the pixel can show (footM: the pixel's size there, m; rKm the world's
 * radius): each octave a quarter of the last (84 km, 21, 5, 1.3 km and 330 m on a world Damian's size), faded in as
 * it grows past a pixel and a half, so the clouds sharpen as you come in and never swim.
 */
export function cloudCover(C, fu, fv, footM, rKm, seed, octaves = 5) {
  if (fu < 0 || fu >= TEX_W) fu -= TEX_W * Math.floor(fu / TEX_W);
  if (fv < 0) fv = 0; else if (fv > TEX_H - 1.001) fv = TEX_H - 1.001;
  const i0 = fu | 0, j0 = fv | 0, i1 = i0 + 1 < TEX_W ? i0 + 1 : 0, wu = fu - i0, wv = fv - j0, r0 = j0 * TEX_W, r1 = r0 + TEX_W;
  const base = ((C[r0 + i0] * (1 - wu) + C[r0 + i1] * wu) * (1 - wv) + (C[r1 + i0] * (1 - wu) + C[r1 + i1] * wu) * wv) / 255;
  if (base <= 0.002) return 0;
  // the billows: strongest where the sky is half covered (a broken deck), none under a clear sky or an overcast one
  const env = 3.2 * base * (1 - base) + 0.15;
  let cell = ((Math.PI * rKm) / (TEX_H - 1) / DETAIL_K) * COSLAT[j0], k = DETAIL_K, amp = 0.9, d = 0;
  const foot = (footM / 1000) * 1.5, o = seed * 5.3;
  for (let q = 0; q < octaves; q++, cell *= 0.25, k *= 4, amp *= 0.62) {
    const w = cell / foot - 1;
    if (w <= 0) break;
    d += (w < 1 ? w : 1) * amp * (detail(fu * k + o + q * 137.3, fv * k + o + q * 71.9) - 0.5);
  }
  const a = base + d * env;
  return a <= 0 ? 0 : a >= 1 ? 1 : a;
}

/**
 * The fair-weather cumulus: a cloud or none in each cell of a grid CU_KM across (a hash's draw: as many as the cover
 * asks), each round, its middle and its size drawn too (a fifth to a half of the cell's width), its edge billowing (a
 * finer noise a few hundred meters across). How much cloud at (x, y) km: 0..1 (as near as the pixel shows it: past
 * half a cell a pixel holds several, and shows their mean, K.cuMean).
 */
const CU_KM = 2.4;
function cumulusAt(K, x, y, footKm) {
  const fk = footKm / CU_KM;
  if (fk >= 0.4) return K.cuMean;
  const bil = detail(x / 0.45 + 13.1, y / 0.45 + 7.7) - 0.5, soft = 0.14 + fk * 0.8;
  // (two grids of cells, the second smaller, turned and shifted, so the clouds keep no rows)
  let best = cuCells(K, x / CU_KM, y / CU_KM, 601, bil, soft);
  const x2 = (0.8 * x - 0.6 * y) / (CU_KM * 0.71) + 17.3, y2 = (0.6 * x + 0.8 * y) / (CU_KM * 0.71) + 5.9, b2 = cuCells(K, x2, y2, 701, bil, soft);
  if (b2 > best) best = b2;
  best *= 0.92;
  return fk > 0.12 ? best + (K.cuMean - best) * ((fk - 0.12) / 0.28) : best;
}
/** One grid of cumulus cells at (gx, gy) cells (cumulusAt's): the most cloud of the nine cells round it. */
function cuCells(K, gx, gy, s, bil, soft) {
  const i0 = Math.floor(gx), j0 = Math.floor(gy);
  let best = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const i = i0 + di, j = j0 + dj;
    if (hash(i, j, s) > K.cuP) continue;
    const cx = i + 0.12 + 0.76 * hash(i, j, s + 2), cy = j + 0.12 + 0.76 * hash(i, j, s + 4), R = 0.16 + 0.26 * hash(i, j, s + 6);
    const ex = gx - cx, ey = gy - cy, d = Math.sqrt(ex * ex + ey * ey) / R, v = (1 - d + 0.35 * bil) / soft;
    if (v > 0) { const c = v >= 1 ? 1 : v * v * (3 - 2 * v); if (c > best) best = c; }
  }
  return best;
}

/**
 * A world's clouds as the sea's pass and its ball read them, made once a texture and body: { C (the map's), rKm,
 * seed, cu (the fair-weather cumulus's cover: its look's, 0 for none), cuP (the share of its cells with a cloud), cuMean
 * (its mean cover, measured), kmT (a texel's km north to south), storm (Blackwater's frame in the map's own: n0, e, n,
 * and Rm; or null) }.
 */
const cloudCtx = new WeakMap();
export function cloudsOf(body, tex) {
  let K = cloudCtx.get(body);
  if (K && K.tex === tex) return K;
  const L = lookOfAny(body.b) || {}, cu = L.cumulus || 0;
  let storm = null;
  if (hasCoast(body)) {
    const F = coastFrame(body), [e1, e2, ax] = body.basis, tf = (v) => [v[0] * e1[0] + v[1] * e1[1] + v[2] * e1[2], v[0] * e2[0] + v[1] * e2[1] + v[2] * e2[2], v[0] * ax[0] + v[1] * ax[1] + v[2] * ax[2]];
    storm = { n0: tf(F.n0), e: tf(F.e), n: tf(F.n), Rm: F.Rm };
  }
  K = { tex, C: tex.clouds || null, rKm: body.R, seed: body.seed % 977, cu, cuP: Math.min(1, cu / 0.5), cuMean: 0, kmT: (Math.PI * body.R) / (TEX_H - 1), storm };
  // (the cumulus's mean cover, as a pixel holding many of them shows it: measured once over the field itself)
  if (cu > 0) { let m = 0; for (let q = 0; q < 4096; q++) m += cumulusAt(K, hash(q, 1, 611) * 500, hash(q, 2, 613) * 500, 0); K.cuMean = m / 4096; }
  cloudCtx.set(body, K);
  return K;
}
/**
 * How much cloud there is at a point (0..1): the map's (cloudCover), the fair-weather cumulus (cells a kilometer or two
 * across, as many as the look's cover, each with a hard-ish edge as near as the pixel shows it, their average cover
 * beyond), and Blackwater's storm round its middle (its edge ragged): one sheet, the same from orbit and from under it.
 * K: cloudsOf's; off: the drift (texels); (tx, ty, tz) the point's up in the map's frame; fu, fv its texels.
 * (Where this approximates: the cumulus is a flat sheet with the rest; its cells keep their places as the map's clouds
 * drift.)
 */
export function cloudAt(K, off, fu, fv, tx, ty, tz, footM, octaves = 5) {
  let a = K.C ? cloudCover(K.C, fu + off, fv, footM, K.rKm, K.seed, octaves) : 0;
  if (K.cu > 0) {
    const cl = COSLAT[fv < 0 ? 0 : fv > TEX_H - 1 ? TEX_H - 1 : fv | 0], c = cumulusAt(K, ((((fu + off) % TEX_W) + TEX_W) % TEX_W) * K.kmT * cl, fv * K.kmT, footM / 1000);
    a = a + c - a * c;
  }
  if (K.storm) { const s = stormCover(K.storm, tx, ty, tz); if (s > 0) a = a + s - a * s; }
  return a;
}
/**
 * cloudAt's three parts apart (the 3D deck's kinds of cloud: gpu-cloud3d.js): out = [the map's broad cover, the fair-weather cumulus, Blackwater's storm], each 0..1; the same fields, the same
 * footprint rules, so their union (a + b - a * b) is cloudAt's own value.
 */
export function cloudParts(K, off, fu, fv, tx, ty, tz, footM, octaves, out) {
  out[0] = K.C ? cloudCover(K.C, fu + off, fv, footM, K.rKm, K.seed, octaves) : 0;
  out[1] = 0;
  if (K.cu > 0) { const cl = COSLAT[fv < 0 ? 0 : fv > TEX_H - 1 ? TEX_H - 1 : fv | 0]; out[1] = cumulusAt(K, ((((fu + off) % TEX_W) + TEX_W) % TEX_W) * K.kmT * cl, fv * K.kmT, footM / 1000); }
  out[2] = K.storm ? stormCover(K.storm, tx, ty, tz) : 0;
  return out;
}
/** Blackwater's cloud at a point (its up in the map's frame): its core, its edge ragged, fading out over 30% of its reach. */
function stormCover(S, tx, ty, tz) {
  const w = tx * S.n0[0] + ty * S.n0[1] + tz * S.n0[2];
  if (w < 0.995) return 0;
  const x = (S.Rm * (tx * S.e[0] + ty * S.e[1] + tz * S.e[2])) / w - BLACKWATER.x, y = (S.Rm * (tx * S.n[0] + ty * S.n[1] + tz * S.n[2])) / w - BLACKWATER.y;
  return stormAt(x, y);
}
/** Blackwater's cloud at (x, y) m from its middle: 1 in its core, a ragged edge (its towers' bases) round it. */
function stormAt0(x, y) {
  const u = x / STORM.ax, v = y / STORM.ay, r2 = u * u + v * v;
  if (r2 > 2.2) return 0;
  const r = Math.sqrt(r2) * (1 + 0.28 * (detail(x / 2600 + 51.7, y / 2600 + 3.1) - 0.5) + 0.12 * (detail(x / 900 + 7.7, y / 900 + 33.3) - 0.5));
  const k = (1.12 - r) / 0.3;
  return k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k);
}
/** How high Blackwater's towers stand over (x, y) m from its middle (m): highest in its core, billowing. */
const stormTop0 = (x, y) => STORM.base + (STORM.top - STORM.base) * (0.55 + 0.45 * stormAt0(x * 1.25, y * 1.25)) * (0.82 + 0.36 * detail(x / 3100 + 17.9, y / 3100 + 61.3));
// (both kept on a grid of 100 m over the storm's reach, each node worked out the first time it's asked for, bilinear
// between: the storm stands still, and a ray through it asks for some tens of points)
const SG_D = 100, SG_NX = Math.ceil((3 * STORM.ax) / SG_D) + 2, SG_NY = Math.ceil((3 * STORM.ay) / SG_D) + 2, SG_X0 = -1.5 * STORM.ax, SG_Y0 = -1.5 * STORM.ay;
const SG_A = new Float32Array(SG_NX * SG_NY).fill(NaN), SG_T = new Float32Array(SG_NX * SG_NY).fill(NaN);
function sgNode(G, f, o) {
  let v = G[o];
  if (v !== v) { const i = o % SG_NX, j = (o / SG_NX) | 0; v = G[o] = f(SG_X0 + i * SG_D, SG_Y0 + j * SG_D); }
  return v;
}
function sgAt(G, f, x, y) {
  const fx = (x - SG_X0) / SG_D, fy = (y - SG_Y0) / SG_D, i = Math.floor(fx), j = Math.floor(fy);
  if (i < 0 || j < 0 || i >= SG_NX - 1 || j >= SG_NY - 1) return f(x, y);
  const a = fx - i, b = fy - j, o = j * SG_NX + i;
  return (sgNode(G, f, o) * (1 - a) + sgNode(G, f, o + 1) * a) * (1 - b) + (sgNode(G, f, o + SG_NX) * (1 - a) + sgNode(G, f, o + SG_NX + 1) * a) * b;
}
function stormAt(x, y) {
  const u = x / STORM.ax, v = y / STORM.ay;
  return u * u + v * v > 2.25 ? 0 : sgAt(SG_A, stormAt0, x, y);
}
const stormTop = (x, y) => sgAt(SG_T, stormTop0, x, y);
/**
 * Blackwater's cloud cover on its grid (every node worked out: stormAt0 at each, as sgAt reads them, float32), for the
 * card's texture (gpu-ocean.js): { nx, ny, d (m between nodes), x0, y0 (the first node's place, m), data }.
 */
export function stormGrid() {
  const data = new Float32Array(SG_NX * SG_NY);
  for (let o = 0; o < data.length; o++) data[o] = sgNode(SG_A, stormAt0, o);
  return { nx: SG_NX, ny: SG_NY, d: SG_D, x0: SG_X0, y0: SG_Y0, data };
}
/** The storm's own numbers for the card's shader (its reach in m, the sheet's base and top): STORM. */
export const STORM_SHAPE = STORM;

/**
 * The sky's light along a direction from a world's surface (the same sky drawn above the horizon there, render.js
 * drawSky): its color c, how strong k, el the direction's height (the sine of its elevation), s its cosine to the
 * sun. Into out. dust: the world's air's (scatter.js dustOf), 0 for none.
 */
export function skyLight(c, k, el, s, out, dust = 0) {
  // (dust: the world's, scatter.js: the glow round the star the air's aerosols scatter forward, a lobe of its own over the cosine's twelfth power)
  const h = 1 - (el > 0 ? el : 0), s2 = s * s, s4 = s2 * s2, kk = k * (0.4 + 0.6 * h * h) + (s > 0 ? k * s4 * s4 * s4 * 0.8 : 0) + (dust > 0 ? k * aureoleK(dust, s) : 0);
  out[0] = 3 + c[0] * kk; out[1] = 4 + c[1] * kk; out[2] = 9 + c[2] * kk;
  return out;
}
const SKY = [0, 0, 0], RR = [0, 0, 0];

/**
 * The glint's light (its radiance against a white wall's in full sun, g) as the picture shows it: how far toward the
 * sun's own color a pixel goes, 1 − (1 + 2g)^−½ (a tenth for a faint far sheen, two fifths for a wall's worth, 0.78
 * for ten walls', 0.93 for a hundred: the eye's and film's way with a glare, which never quite reaches the sun's own
 * color, so the path's core shades off to its edges).
 */
export const GK = Float32Array.from({ length: 1026 }, (_, i) => { const u = Math.min(i, 1023.999) / 1024, g = u / (1 - u); return 1 - Math.pow(1 + g * 2, -0.5); });
const glintK = (g) => { const f = (g / (1 + g)) * 1024, i = f | 0; return GK[i] + (GK[i + 1] - GK[i]) * (f - i); };

/**
 * The sea's light at a point: its water's own color W (wr, wg, wb, waterBody's, lit fully), the shadowable share of it
 * the floor makes (bed), the surface's normal as the pixel shows it (nx, ny, nz: the macro up and the resolved slopes),
 * the point's own up (ux, uy, uz), the eye's ray to it (vx, vy, vz: unit), the sun's direction (Lx, Ly, Lz), sig2 the
 * slopes' variance the pixel can't show (Cox-Munk's whole from afar), the sky (skyC; skyA its air's strength, before
 * the sun: render.js skyFill's), lit (1 in sunlight, less under a cloud's shadow), whitecap (the share of the sea white
 * with foam too small to see). Into out: [r, g, b]; returns the rough sea's reflectance there. SUN_SHARE: the share of
 * it a shadow on the water takes away.
 */
export function seaLight(wr, wg, wb, bed, nx, ny, nz, ux, uy, uz, vx, vy, vz, Lx, Ly, Lz, sig2, skyC, skyA, lit, whitecap, out, dust = 0) {
  let mu = -(vx * nx + vy * ny + vz * nz);
  if (mu < 0.001) mu = 0.001;
  const lam = Lx * ux + Ly * uy + Lz * uz, lamN = Lx * nx + Ly * ny + Lz * nz;
  // the light into the water: the sun's (Lambert's, a little past the terminator for the twilight) and the sky's
  const sunE = sunSoft(lam) * lit, sk0 = lam * 2.5 + 0.3, skyK = skyA * (sk0 <= 0 ? 0 : sk0 >= 1 ? 1 : sk0);
  const amb = 0.03 + 0.12 * skyK, E = sunE + amb;
  // the reflection: the rough sea's reflectance, the sky as high as the reflection looks (its mean, the slopes' spread
  // raising it), the sea's own body where a reflected ray turns down into the next wave
  const sigma = Math.sqrt(sig2 > 0 ? sig2 : 0);
  roughRefl(mu, sigma, RR);
  const rx = vx + 2 * mu * nx, ry = vy + 2 * mu * ny, rz = vz + 2 * mu * nz;
  let rel = rx * ux + ry * uy + rz * uz + RR[2];
  if (rel < 0) rel = 0; else if (rel > 1) rel = 1;
  skyLight(skyC, skyK, rel, rx * Lx + ry * Ly + rz * Lz, SKY, dust);
  const Fs = RR[0], Fd = RR[1], F = Fs + Fd, kb = (1 - F) * E, kd = Fd * E * 0.5;
  let r = wr * (kb + kd) + SKY[0] * Fs, g = wg * (kb + kd) + SKY[1] * Fs, b = wb * (kb + kd) + SKY[2] * Fs;
  // (what a shadow takes: the sun's share of the light the floor sends back, and of the water's own body the part from
  // the column of water in the shadow, about a third of it: the rest comes in sideways from the sunlit water round it)
  let shade = (wr + wg + wb) * (kb + kd) * (E > 0 ? sunE / E : 0) * (bed + 0.3 * (1 - bed));
  // the glint: Cox-Munk's slopes, the share facing to mirror the sun into the eye
  if (lam > 0 && lamN > 0) {
    let hx = Lx - vx, hy = Ly - vy, hz = Lz - vz;
    const hl = Math.sqrt(hx * hx + hy * hy + hz * hz);
    hx /= hl; hy /= hl; hz /= hl;
    const cb = hx * nx + hy * ny + hz * nz, s2 = sig2 > 0.0004 ? sig2 : 0.0004;
    if (cb > 0.05) {
      const c2 = cb * cb, e = (1 - c2) / c2 / s2;
      if (e < 30) {
        // (its radiance against a white wall the sun shines straight on: π F p / (4 cos θv cos⁴β), the facets that hide
        // each other at a slant taken out, Smith's for these slopes)
        const p = Math.exp(-e) / (Math.PI * s2), Fh = fresnel(hx * Lx + hy * Ly + hz * Lz), al = Math.sqrt(s2);
        const gl = ((Math.PI * Fh * p) / (4 * mu * c2 * c2)) * smith(mu, al) * smith(lamN, al) * lit;
        const K = glintK(gl), q = ((lam > 1 ? 1 : lam) * 255) | 0, sr = SUN_LOW[q * 3], sg = SUN_LOW[q * 3 + 1], sb = SUN_LOW[q * 3 + 2];
        // (toward the sun's own color: a channel already brighter keeps its own)
        const dr = sr > r ? (sr - r) * K : 0, dg = sg > g ? (sg - g) * K : 0, db = sb > b ? (sb - b) * K : 0;
        r += dr; g += dg; b += db; shade += dr + dg + db;
      }
    }
  }
  // whitecaps too small to see, by how much of the sea they whiten
  if (whitecap > 0) { const w = whitecap * 0.6, fl = WATER.foamA * 255 * E + 0.1 * SKY[2]; r += (fl - r) * w; g += (fl - g) * w; b += (fl * 1.02 - b) * w; }
  const all = r + g + b;
  SUN_SHARE = all > 1 ? (shade < all ? shade / all : 1) : 0;
  out[0] = r; out[1] = g; out[2] = b;
  return F;
}
/** The share of the last seaLight's color that a shadow on the water takes away (0..1). */
export let SUN_SHARE = 0;

/** The wind's strength (m/s) a far pixel of a world's sea is shaded by: its latitude's belt, more under Damian's clouds. */
export const farWind = (body, latRad, cloud, seaK) => beltWind(body, latRad, seaK) * (body.b && body.b.authored === 'damian' ? 1 + cloud : 1);

/** How soft a cloud's shadow on the water is (m: as if seen through a pixel this big). */
const SHADE_FOOT = 700;
/** How far from the point under the eye (m) the near sea's pass shades the water as the ball does from orbit. */
export const FAR_M = 60000;
/**
 * The pixel's size on the water (m, along the eye's slant) from which the near sea's pass shades it as the ball does
 * (seaFar, once a block), and up to which it shades it with its waves: blended between. Past it no wave a pixel could
 * show stands out of the roughness (the wind's sea's peak a pixel or two, the swell's a few).
 */
const FOOT_NEAR = 40, FOOT_FAR = 80;
/**
 * The pixel's size on the water (m) from which the sea is shaded once a block of two by two cells, blended between: the
 * wind's shortest waves under a pixel there, and the rest as the next mip level shows them.
 */
const FOOT_BLOCK = 0.3;
/** The same for blocks of four by four cells: past it the shortest waves the long grid holds are under two pixels. */
const FOOT_BLOCK4 = 3;

// ───────── the sea's floor, as deep as the map has it ─────────
const depthMaps = new WeakMap();
/**
 * How deep a world's sea is a texel at a time (m): Damian's from its own depth model (the one its map is painted
 * from), elsewhere Dean's beach profile by the distance to the nearest dry texel (so the open ocean is deep and only
 * the water by a shore shallow). Made once a texture.
 */
export function depthMapOf(body, tex) {
  let D = depthMaps.get(tex);
  if (D) return D;
  D = new Float32Array(TEX_W * TEX_H);
  if (hasCoast(body)) {
    const [e1, e2, ax] = body.basis;
    for (let j = 0; j < TEX_H; j++) {
      const lat = (j / (TEX_H - 1) - 0.5) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
      for (let i = 0; i < TEX_W; i++) {
        const lon = ((i + 0.5) / TEX_W) * TAU, c = Math.cos(lon) * cl, s = Math.sin(lon) * cl;
        D[j * TEX_W + i] = damianDepthM(body, [e1[0] * c + e2[0] * s + ax[0] * sl, e1[1] * c + e2[1] * s + ax[1] * sl, e1[2] * c + e2[2] * s + ax[2] * sl]);
      }
    }
  } else {
    // (the distance to dry land, texels: two passes of a chamfer transform, east and west wrapping)
    const M = seaMaskOf(body), dist = new Float32Array(TEX_W * TEX_H).fill(1e9);
    for (let k = 0; k < M.length; k++) if (!M[k]) dist[k] = 0;
    const kmT = (Math.PI * body.R) / (TEX_H - 1);
    for (let pass = 0; pass < 2; pass++) {
      const fw = pass === 0;
      for (let jj = 0; jj < TEX_H; jj++) {
        const j = fw ? jj : TEX_H - 1 - jj, cl = COSLAT[j];
        for (let ii = 0; ii < TEX_W; ii++) {
          const i = fw ? ii : TEX_W - 1 - ii, k = j * TEX_W + i, il = (i - 1 + TEX_W) % TEX_W, ir = (i + 1) % TEX_W, jn = fw ? j - 1 : j + 1;
          let d = dist[k];
          const side = fw ? il : ir;
          if (dist[j * TEX_W + side] + cl < d) d = dist[j * TEX_W + side] + cl;
          if (jn >= 0 && jn < TEX_H) { const v = dist[jn * TEX_W + i] + 1; if (v < d) d = v; }
          dist[k] = d;
        }
      }
    }
    const ww = body.type === 'water_world';
    for (let k = 0; k < D.length; k++) D[k] = ww ? 4000 : deanDepth(dist[k] * kmT * 1000);
  }
  depthMaps.set(tex, D);
  return D;
}
/** A depth map's depth at texels (fu, fv), bilinear (m). */
function depthAt(D, fu, fv) {
  if (fu < 0 || fu >= TEX_W) fu -= TEX_W * Math.floor(fu / TEX_W);
  if (fv < 0) fv = 0; else if (fv > TEX_H - 1.001) fv = TEX_H - 1.001;
  const i0 = fu | 0, j0 = fv | 0, i1 = i0 + 1 < TEX_W ? i0 + 1 : 0, a = fu - i0, b = fv - j0, r0 = j0 * TEX_W, r1 = r0 + TEX_W;
  return (D[r0 + i0] * (1 - a) + D[r0 + i1] * a) * (1 - b) + (D[r1 + i0] * (1 - a) + D[r1 + i1] * a) * b;
}

/**
 * A world's sea from afar, the inputs that don't change across a frame: { body, D (its depth map), K (its clouds:
 * cloudsOf), off (their drift, texels), CC (their color), seaK, skyC, skyA }. Made by the caller once a frame.
 */
export function seaFarCtx(body, tex, off, CC, seaK, skyC, skyA) {
  return { body, D: depthMapOf(body, tex), K: cloudsOf(body, tex), off, CC, seaK, skyC, skyA, dust: dustOf(body.b || body) };
}
const SF = [0, 0, 0];
/**
 * The sea far off, as a pixel of it shows it from orbit (render.js sphereFill's water, and the near world's sea past
 * FAR_M, so the two are the same where one hands over to the other): its water's own color by the map's depth, lit as
 * seaLight lights it, the slopes' spread by the wind of its latitude (stronger under Damian's clouds), the clouds'
 * shadows on it and the clouds' sheet over it, each where the sheet is, 2 km up (the sun's ray from the water, the
 * eye's ray to it). X: seaFarCtx's; (tx, ty, tz): the point's up in the map's frame (e1, e2, the axis); fu, fv its
 * texels; (vx, vy, vz) the eye's ray to it (unit, the same frame); (Lx, Ly, Lz) the sun; footM the pixel's size there
 * (m). Into out; returns how much cloud is over it (0..1). cloudA: that, if the caller has it; sheetK: how much of the
 * sheet shows.
 */
export function seaFar(X, tx, ty, tz, fu, fv, vx, vy, vz, Lx, Ly, Lz, footM, out, cloudA = -1, sheetK = 1) {
  const lam = Lx * tx + Ly * ty + Lz * tz;
  let mu = -(vx * tx + vy * ty + vz * tz);
  if (mu < 0.001) mu = 0.001;
  const n2 = WATER.n * WATER.n, cv = Math.sqrt(Math.max(0, 1 - (1 - mu * mu) / n2)), cs = Math.sqrt(Math.max(0, 1 - (1 - lam * lam) / n2));
  const bed = waterBody(depthAt(X.D, fu, fv), cv, cs, 0.35, SF);
  waterMottle(fu, fv, footM, X.K.rKm, X.K.seed, SF);
  let cl0 = 0, lit = 1;
  const K = X.K;
  if (K.C || K.cu || K.storm) {
    cl0 = K.C ? cloudCover(K.C, fu + X.off, fv, 1e9, K.rKm, K.seed) : 0;
    if (lam > 0.02) {
      const s = Math.min(CLOUD_H / 1000 / lam, 165);
      offTexel(tx, ty, tz, Lx * s, Ly * s, Lz * s, K.rKm, OT);
      lit = 1 - 0.72 * cloudAt(K, X.off, fu + OT[0], fv + OT[1], tx + (Lx * s) / K.rKm, ty + (Ly * s) / K.rKm, tz + (Lz * s) / K.rKm, footM > SHADE_FOOT ? footM : SHADE_FOOT, 2);
    }
  }
  const U = farWind(X.body, Math.asin(tz > 1 ? 1 : tz < -1 ? -1 : tz), cl0, X.seaK);
  seaLight(SF[0], SF[1], SF[2], bed, tx, ty, tz, tx, ty, tz, vx, vy, vz, Lx, Ly, Lz, coxMunk(U), X.skyC, X.skyA, lit, whitecapCover(U), out, X.dust);
  const a = cloudA >= 0 ? cloudA : cloudSheet(X, tx, ty, tz, fu, fv, vx, vy, vz, footM) * sheetK;
  if (a > 0) {
    // (a cloud lit from behind has a silver lining: scatter.js silverAt, looking toward the sun)
    const sh = 0.03 + sunSoft(lam) + silverAt(vx * Lx + vy * Ly + vz * Lz, lam), CC = X.CC;
    out[0] += (CC[0] * sh - out[0]) * a; out[1] += (CC[1] * sh - out[1]) * a; out[2] += (CC[2] * sh - out[2]) * a;
    SUN_SHARE *= 1 - a;
  }
  return a;
}
/**
 * The clouds' sheet seen from above over a point of a world (its up (tx, ty, tz) in the map's frame, its texels fu, fv;
 * the eye's ray (vx, vy, vz)): where the ray crossed the sheet 2 km up on its way down (as far back toward the eye as
 * the sheet is high over the slant), how much cloud is there (0..1). X: seaFarCtx's.
 */
export function cloudSheet(X, tx, ty, tz, fu, fv, vx, vy, vz, footM) {
  const K = X.K;
  if (!K.C && !K.cu && !K.storm) return 0;
  let mu = -(vx * tx + vy * ty + vz * tz);
  if (mu < 0.0005) mu = 0.0005;
  const s = Math.min(CLOUD_H / 1000 / mu, 165);
  offTexel(tx, ty, tz, -vx * s, -vy * s, -vz * s, K.rKm, OT);
  return cloudAt(K, X.off, fu + OT[0], fv + OT[1], tx - (vx * s) / K.rKm, ty - (vy * s) / K.rKm, tz - (vz * s) / K.rKm, footM);
}
/**
 * The open water's color seen from afar varied a little (±6%: its plankton and the currents that carry it, in patches
 * tens of kilometers across), as near as the pixel shows it, so the map's big texels don't show as creases: into c.
 */
export function waterMottle(fu, fv, footM, rKm, seed, c) {
  let cell = ((Math.PI * rKm) / (TEX_H - 1) / DETAIL_K) * COSLAT[fv < 0 ? 0 : fv > TEX_H - 1 ? TEX_H - 1 : fv | 0], k = DETAIL_K * 4, d = 0, amp = 0.09;
  cell *= 0.25;
  const foot = (footM / 1000) * 1.5, o = seed * 3.1 + 29;
  for (let q = 0; q < 2; q++, cell *= 0.25, k *= 4, amp *= 0.6) {
    const w = cell / foot - 1;
    if (w <= 0) break;
    d += (w < 1 ? w : 1) * amp * (detail(fu * k + o, fv * k + o) - 0.5);
  }
  if (d !== 0) { const m = 1 + d; c[0] *= m; c[1] *= m; c[2] *= m; }
  return c;
}
const OT = [0, 0];
/** How many texels (fu, fv) an offset (ox, oy, oz) km from the point (tx, ty, tz) moves (to first order): into out. */
export function offTexel(tx, ty, tz, ox, oy, oz, rKm, out) {
  let r2 = tx * tx + ty * ty;
  if (r2 < 0.0025) r2 = 0.0025;
  const rr = Math.sqrt(r2);
  out[0] = ((-ox * ty + oy * tx) / (r2 * rKm)) * (TEX_W / TAU);
  out[1] = ((-(ox * tx + oy * ty) * tz + oz * r2) / (rr * rKm)) * ((TEX_H - 1) / Math.PI);
  return out;
}
/** A point's texels from its up in the map's frame (as the ball reads its map): into out. */
export function texUV(tx, ty, tz, out) {
  const lat = Math.asin(tz > 1 ? 1 : tz < -1 ? -1 : tz), lon = Math.atan2(ty, tx);
  let fu = ((lon / TAU) * TEX_W) % TEX_W; if (fu < 0) fu += TEX_W;
  out[0] = fu; out[1] = Math.max(0, Math.min(TEX_H - 1.001, (lat / Math.PI + 0.5) * (TEX_H - 1)));
  return out;
}

// ───────── the air ─────────
/** The haze's thickness (m): an aerosol's scale height, its density e^(−z/HZ). */
const HZ = 1200;
/**
 * Koschmieder's optical depth through the haze over d m from height z0 to height z1 (m), β0 its extinction at the sea
 * (3.912 / visibility): the density falling off with height, so a ray climbing out of it crosses little of it.
 */
export function hazeTau(beta0, d, z0, z1) {
  const a = Math.exp(-(z0 > 0 ? z0 : 0) / HZ), dz = z1 - z0;
  if (dz > -1 && dz < 1) return beta0 * d * a;
  const b = Math.exp(-(z1 > 0 ? z1 : 0) / HZ);
  return (beta0 * d * HZ * (a - b)) / dz;
}

/**
 * The haze's extinction at the sea (Koschmieder's β0, per meter) for a world's air: a sea air's visibility 25 km in a
 * thick, humid air such as Damian's trades (atmo 0.8), farther in a thinner one.
 */
export const hazeBeta = (atmo) => 3.912 / Math.max(15000, Math.min(120000, 20000 / atmo));
/**
 * The haze seen down through a world's whole air from above it (render.js sphereFill, from orbit): at a point of its
 * ball (its up n, the eye's ray d to it, mu their cosine, the sun L, all in one frame) the optical depth β0 HZ / mu (the
 * aerosol's column, slanted), toward the sky's color at the horizon there (skyC, its strength skyA before the sun).
 * Into out: [r, g, b, how much of it]. The same haze the near sea's pass has (air), so the two meet.
 */
export function hazeOver(beta, mu, nx, ny, nz, dx, dy, dz, L, skyC, skyA, out) {
  const dl = Math.sqrt(dx * dx + dy * dy + dz * dz), m = mu > 0.02 ? mu : 0.02, lam = L[0] * nx + L[1] * ny + L[2] * nz;
  out[3] = 1 - Math.exp(-(beta * HZ) / m);
  // (the ray's way along the ground there, and the sun's height: the horizon's sky that way, as the sea's pass has it)
  const vd = (dx * nx + dy * ny + dz * nz) / dl, hx = dx / dl - vd * nx, hy = dy / dl - vd * ny, hz = dz / dl - vd * nz, hl = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
  const sk0 = lam * 2.5 + 0.3;
  skyLight(skyC, skyA * (sk0 <= 0 ? 0 : sk0 >= 1 ? 1 : sk0), 0, (hx * L[0] + hy * L[1] + hz * L[2]) / hl, out);
  return out;
}

// ───────── the near sea's pass ─────────
const LN4 = Math.log(4);
const sm = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/**
 * How much a pixel stretches along the water seen at cosine mu from straight down: its footprint, across it over this,
 * is the size its waves are read at (mu^0.7: between the geometric mean of its two sides and its long side, so a pixel
 * near the horizon reads waves no finer than it can show along its length: no sparkle there).
 */
const SLANT = Float32Array.from({ length: 1026 }, (_, i) => Math.pow(Math.max(0.02, Math.min(i, 1024) / 1024), 0.7));
const slant = (mu) => {
  // (from its table: linear between 1025 points over 0..1, within 0.03% of the power)
  const f = (mu > 0.02 ? (mu < 1 ? mu : 1) : 0.02) * 1024, i = f | 0;
  return SLANT[i] + (SLANT[i + 1] - SLANT[i]) * (f - i);
};
/** A swell grid's values at (x, y) (bilinear), weighted by w and added into acc: [h, he, hn, brk]. */
function addLevel(Lv, x, y, w, acc) {
  const N = Lv.N, fx = (x - Lv.x0) / Lv.s, fy = (y - Lv.y0) / Lv.s;
  let i = fx | 0, j = fy | 0;
  if (i < 0) i = 0; else if (i > N - 2) i = N - 2;
  if (j < 0) j = 0; else if (j > N - 2) j = N - 2;
  const a = fx - i, b = fy - j, o = j * N + i;
  const w00 = (1 - a) * (1 - b) * w, w10 = a * (1 - b) * w, w01 = (1 - a) * b * w, w11 = a * b * w;
  const H = Lv.h, E = Lv.he, Nn = Lv.hn, B = Lv.brk;
  acc[0] += H[o] * w00 + H[o + 1] * w10 + H[o + N] * w01 + H[o + N + 1] * w11;
  acc[1] += E[o] * w00 + E[o + 1] * w10 + E[o + N] * w01 + E[o + N + 1] * w11;
  acc[2] += Nn[o] * w00 + Nn[o + 1] * w10 + Nn[o + N] * w01 + Nn[o + N + 1] * w11;
  acc[3] += B[o] * w00 + B[o + 1] * w10 + B[o + N] * w01 + B[o + N + 1] * w11;
}
/** How far inside a level a point is, as a weight: 1 well in, falling to 0 over the last eighth toward its edge. */
function inside(Lv, x, y) {
  const n = Lv.N - 1, fx = (x - Lv.x0) / Lv.s, fy = (y - Lv.y0) / Lv.s, m = Math.min(fx, fy, n - fx, n - fy);
  return m <= 0 ? 0 : m >= n * 0.125 ? 1 : m / (n * 0.125);
}

export class SeaPass {
  constructor() {
    this.field = new SeaField();
    this.acc = new Float64Array(4);
    this.wind = new Float64Array(6);
    this.col = new Float64Array(3);
    this.p3 = new Float64Array(2);
    this.cells = { t: new Float64Array(320 * 180), z: new Float64Array(320 * 180), k: new Uint8Array(320 * 180) };
    // (what's worked out once a block of two by two cells, and the frame it was worked out in: the far sea's color, and
    // the near sea's clouds (their shadow on it, their reflection in it, the sheet over it))
    this.bc = new Float64Array(160 * 90 * 5); this.bcAt = new Int32Array(160 * 90).fill(-1);
    this.bc4 = new Float64Array(80 * 45 * 5); this.bc4At = new Int32Array(80 * 45).fill(-1);
    // (what changes slowly across the picture, worked out at nodes every four cells and blended between them: the near
    // sea's clouds and wind and mottle (slow), the far sea's whole color (far); each node's frame, negative where its
    // ray misses the sea)
    this.ngSlow = new Float64Array(NG_W * NG_H * 5); this.ngSlowAt = new Int32Array(NG_W * NG_H);
    this.ngFar = new Float64Array(NG_W * NG_H * 5); this.ngFarAt = new Int32Array(NG_W * NG_H); this.frame = 0; this.blockN = 1;
    this.stC = new Float64Array(5); this.stAt = -1; this.stFrame = -1;
    // (the sky's clouds seen from under them, worked out at the corners of blocks of two by two cells)
    this.skyG = new Float64Array(161 * 91 * 4); this.skyGAt = new Int32Array(161 * 91).fill(-1);
    this.stats = {};
    // the frame, worked out once a frame (one shape, so the loops reading it stay quick): the eye's frame (E, Nn, nE:
    // east, north, up at the point under it; their parts in the map's frame Et, Nt, Ut), the camera in it (cf, cr, cu),
    // the sun (L, and Lt in the map's frame), the anchor's plane round the point under the eye (XY0, J: a meter east and
    // north there), the map's texels there and per meter (T0, dfu, dfv), the eye's height H (m), the world's radius Rm
    this.F = {
      body: null, tex: null, X: null, K: null, CC: null, E: null, Nn: null, nE: null, Et: null, Nt: null, Ut: null, cf: null, cr: null, cu: null, L: null, Lt: null,
      XY0: null, J: null, T0: null, dfu: null, dfv: null, H: 0, Rm: 0, rKm: 0, mt: 0, curve: 0, amax: 1, smax: 0, reach: 0, U: 0, sig2CM: 0, seaK: 1, seed: 1,
      cloudOff: 0, sheetK: 1, skyC: null, skyA: 0, skyK: 0, atmo: 0, beta: 0, hazeA: 1, wOrb: 0, limb: null, rimC: null, slide: 0, above: true, clouds: false,
      wc: 0, trains: null, storm: null, farT: null, farS: null, lamMax: 0, coast: false, G: null, levels: null, windE: 1, windN: 0, drift: 0, streak: 0, spume: 0, Lh: 1,
      stormXY: null, cfp: null,
    };
  }

  /**
   * The near world's sea drawn into the raster R: its pixels below the horizon where nothing nearer is drawn (the land
   * the ground's mesh drew stands in front where it's nearer, so the shore is where the water meets it), each with its
   * depth, and its clouds' sheet. f: the frame, as render.js ground() has it: { body, eyeB (the eye, body-fixed km),
   * fB, rB, uB (the camera's axes there), Lb (the sun's direction there), mt (the mission's clock, s), tex (the world's
   * map), atmo, hazeC, hor (km), air (the air the eye is in, render.js skyFill's, or null), skyC, skyA (the air's
   * strength before the sun), airD (the air's depth, km), vel (m/s: how fast the eye crosses the water), limb, rimC (the
   * ball's, for its rim from high up), cloudOff (texels: the clouds' drift), CC (their color), seed, seaK }.
   */
  draw(R, f) {
    const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
    const t0 = now();
    this.setup(R, f);
    const t1 = now();
    const m = this.march(R);
    const t2 = now();
    const seaPx = this.shade(R);
    const t3 = now();
    const A0 = this.A0;
    this.stats = { build: this.field.ms, pre: +(t1 - t0).toFixed(1), march: +(t2 - t1).toFixed(1), shade: +(t3 - t2).toFixed(1), ms: +(t3 - t0).toFixed(1), marched: m.marched, steps: m.marched ? +(m.steps / m.marched).toFixed(1) : 0, sea: seaPx, own: this.nPix, mids: this.nMid, amax: +this.F.amax.toFixed(2), U: +this.F.U.toFixed(1), Hs: +anchorHs(A0).toFixed(2) };
    return this.stats;
  }

  /** The frame's numbers (this.F), and the waves' grids worked out for now. */
  setup(R, f) {
    const F = this.F, { body, eyeB, fB, rB, uB, Lb, mt, tex } = f;
    const Rm = body.R * 1000;
    const eyeLen = Math.hypot(eyeB[0], eyeB[1], eyeB[2]);
    const nE = [eyeB[0] / eyeLen, eyeB[1] / eyeLen, eyeB[2] / eyeLen];
    const H = (eyeLen - body.R) * 1000;
    const A0 = anchorFor(body, nE);
    this.A0 = A0;
    // the eye's own frame: east and north (along the anchor's), up
    const ed = dot(A0.e, nE);
    let ex = A0.e[0] - nE[0] * ed, ey = A0.e[1] - nE[1] * ed, ez = A0.e[2] - nE[2] * ed;
    const el = Math.hypot(ex, ey, ez); ex /= el; ey /= el; ez /= el;
    const E = [ex, ey, ez], Nn = [nE[1] * ez - nE[2] * ey, nE[2] * ex - nE[0] * ez, nE[0] * ey - nE[1] * ex];
    const loc = (v) => [dot(v, E), dot(v, Nn), dot(v, nE)];
    // the anchor's plane round the point under the eye: where a point a few hundred meters east or north of it falls
    const XY0 = planeXY(A0, nE, [0, 0]), J = [0, 0, 0, 0], d3 = [0, 0, 0], q2 = [0, 0];
    const at = (a, b) => { const px = nE[0] * Rm + E[0] * a + Nn[0] * b, py = nE[1] * Rm + E[1] * a + Nn[1] * b, pz = nE[2] * Rm + E[2] * a + Nn[2] * b, l = Math.hypot(px, py, pz); d3[0] = px / l; d3[1] = py / l; d3[2] = pz / l; return d3; };
    planeXY(A0, at(500, 0), q2); J[0] = q2[0]; J[2] = q2[1]; planeXY(A0, at(-500, 0), q2); J[0] = (J[0] - q2[0]) / 1000; J[2] = (J[2] - q2[1]) / 1000;
    planeXY(A0, at(0, 500), q2); J[1] = q2[0]; J[3] = q2[1]; planeXY(A0, at(0, -500), q2); J[1] = (J[1] - q2[0]) / 1000; J[3] = (J[3] - q2[1]) / 1000;
    // the eye's frame in the map's (e1, e2, the axis: where its texels, its clouds and the far sea are worked out)
    const [e1, e2, ax] = body.basis, tf = (v) => [dot(v, e1), dot(v, e2), dot(v, ax)];
    const Et = tf(E), Nt = tf(Nn), Ut = tf(nE);
    // the map round the point under the eye: its texels, and how they change a meter east and north
    const T0 = [0, 0], Te = [0, 0], Tn = [0, 0];
    const uvOf = (n, out) => texUV(dot(n, e1), dot(n, e2), dot(n, ax), out);
    uvOf(nE, T0); uvOf(at(1000, 0), Te); uvOf(at(0, 1000), Tn);
    const dfu = [wrapD(Te[0] - T0[0]) / 1000, wrapD(Tn[0] - T0[0]) / 1000], dfv = [(Te[1] - T0[1]) / 1000, (Tn[1] - T0[1]) / 1000];
    // the waves near: the grids worked out for now (none from so high that even the longest swell is under a pixel)
    const scale = R.scale || 1, F1 = R.focal / scale;
    const lamMax = Math.max(A0.trains.reduce((m, t) => Math.max(m, t.lam), 0), A0.storm ? A0.storm.reduce((m, t) => Math.max(m, t.lam), 0) : 0, A0.st.wind.Tp ** 2 * (body.g || 9.81) / TAU * 3);
    const waves = H < lamMax * F1 * 0.5; // (by the picture's 320 × 180 cells: the same at any render scale)
    // (f.gpu: the card draws the near sea (gpu-sea.js): only this frame's numbers are wanted, none of the grids the processor's march reads)
    const field = waves && !f.gpu ? this.field.build(body, nE, H, mt) : NO_FIELD;
    this.field.ms = waves && !f.gpu ? this.field.ms : 0;
    F.waves = waves;
    F.body = body; F.tex = tex; F.CC = f.CC; F.E = E; F.Nn = Nn; F.nE = nE; F.Et = Et; F.Nt = Nt; F.Ut = Ut;
    // (the lamps' pools on the water: o.lamps as render.js ground() hands them on, eye-relative meters in the body's axes, here in the eye's frame, the lamp's own height up)
    F.lamps = (f.lamps || []).slice(0, SEA_LAMP.max).map((l) => ({ p: loc(l.p), d: loc(l.d), range: l.range, k: l.k }));
    F.cf = loc(fB); F.cr = loc(rB); F.cu = loc(uB); F.L = loc(Lb); F.Lt = tf(Lb); F.XY0 = XY0; F.J = J; F.T0 = T0; F.dfu = dfu; F.dfv = dfv;
    F.H = H; F.Rm = Rm; F.rKm = body.R; F.mt = mt; F.curve = 1 / (2 * Rm);
    F.amax = Math.max(0.3, field.amax); F.smax = field.smax; F.reach = Math.min(1.5 * F.amax * F1, 6000);
    // (the march's own: its grids' highest, the short waves on top, and their steepest)
    F.amaxM = Math.max(0.3, field.amaxM || 0); F.smaxM = field.smaxM || 0;
    const st = A0.st;
    F.U = st.U; F.wc = whitecapCover(st.U); F.sig2CM = coxMunk(st.U); F.seaK = f.seaK ?? 1; F.seed = f.seed || 1; F.cloudOff = f.cloudOff || 0;
    F.skyC = f.skyC; F.skyA = f.skyA || 0;
    F.X = seaFarCtx(body, tex, F.cloudOff, f.CC, F.seaK, F.skyC, F.skyA); F.K = F.X.K;
    F.clouds = !!(F.K.C || F.K.cu || F.K.storm);
    const atmo = f.atmo || 0, airIn = !!(f.air && f.air.b === body);
    F.atmo = atmo;
    // the haze: Koschmieder's extinction at the sea for the air's visibility there (thicker air, less far), the sky's
    // strength at the horizon as drawn (its color toward the sun brighter)
    const sk0 = F.L[2] * 2.5 + 0.3;
    // (the sky's strength at the surface, where the haze is: the same whether the eye is in the air or over it)
    F.skyK = F.skyA * (sk0 <= 0 ? 0 : sk0 >= 1 ? 1 : sk0);
    // (a sea air's visibility, Koschmieder's V: 25 km in a thick, humid air such as Damian's trades, farther in a thinner)
    F.beta = atmo ? hazeBeta(atmo) : 0;
    const airD = f.airD || 100;
    // (from the haze's air to the ball's limb and rim, by height: from 20 km up, where the haze lies below, to 300 km)
    const lo = Math.min(airD, 20);
    F.wOrb = sm((H / 1000 - lo) / (300 - lo)); F.limb = f.limb || null; F.rimC = f.rimC || null;
    F.slide = (f.vel || 0) / 30; F.above = H > CLOUD_H;
    // (the clouds' sheet a few hundred meters thick: it thins to nothing as the eye comes up to it, from above or below)
    F.sheetK = sm(Math.abs(H - CLOUD_H) / 300);
    F.trains = A0.trains; F.storm = A0.storm; F.coast = !!A0.coast; F.G = field.G || null; F.levels = field.levels;
    // (the trains longest first, their phases now: for the sea past the grids)
    A0.farT ??= A0.trains.slice().sort((a, b) => b.lam - a.lam);
    A0.farS ??= A0.storm && A0.coast ? A0.storm.slice().sort((a, b) => b.lam - a.lam) : null;
    for (const t of A0.farT) phaseNow(t, mt);
    if (A0.farS) for (const t of A0.farS) phaseNow(t, mt);
    F.farT = A0.farT; F.farS = A0.farS; F.lamMax = Math.max(A0.farT[0] ? A0.farT[0].lam : 0, A0.farS && A0.farS[0] ? A0.farS[0].lam : 0);
    F.windE = Math.cos(st.dir); F.windN = Math.sin(st.dir); F.drift = 0.03 * st.U * mt; F.streak = sm((st.U - 6.5) / 5); F.spume = sm((st.U - 16) / 6);
    F.Lh = Math.hypot(F.L[0], F.L[1]) || 1;
    // Blackwater, from here: its middle on the eye's own plane (m east and north of the point under the eye), if its
    // towers could be in sight (within 300 km)
    F.stormXY = null;
    if (A0.coast && A0.stormSea) {
      const CF = coastFrame(body), bw = [CF.n0[0] * CF.Rm + CF.e[0] * BLACKWATER.x + CF.n[0] * BLACKWATER.y, CF.n0[1] * CF.Rm + CF.e[1] * BLACKWATER.x + CF.n[1] * BLACKWATER.y, CF.n0[2] * CF.Rm + CF.e[2] * BLACKWATER.x + CF.n[2] * BLACKWATER.y];
      const bl = Math.hypot(bw[0], bw[1], bw[2]), w = dot(bw, nE) / bl;
      if (w > 0.999) {
        const sx = (Rm * dot(bw, E)) / (bl * w), sy = (Rm * dot(bw, Nn)) / (bl * w);
        // (its own axes, the coast's east and north, on the eye's plane)
        const ce = [dot(CF.e, E), dot(CF.e, Nn)], cn = [dot(CF.n, E), dot(CF.n, Nn)];
        F.stormXY = { x: sx, y: sy, ce, cn };
      }
    }
  }

  /**
   * The march, a ray to each of the picture's 320 × 180 pixels (at any render scale): from where the ray comes down to
   * the highest crest, while a crest there would still stand a pixel tall; each step as long as the ray can go and not
   * pass under the steepest slope the waves have, and never shorter than a pixel's worth along the water; one secant
   * at the crossing. Past that reach the sea's mean level, a sphere, intersected exactly. Each cell's hit: its distance
   * ahead (t), height (z) and how it was found (k: 1 a crest, 2 the mean level, 0 none, or something nearer drawn).
   */
  march(R) {
    const F = this.F, { cf, cr, cu, XY0, J, H, Rm, curve, reach } = F, amax = F.amaxM, smax = F.smaxM;
    const W1 = 320, H1 = 180, scale = R.scale || 1, W = R.w, Hh = R.h, F1 = R.focal / scale, dep = R.depth;
    const CT = this.cells.t, CZ = this.cells.z, CK = this.cells.k;
    const waves = F.waves && F.levels && F.levels.length;
    let marched = 0, steps = 0;
    for (let y = 0; y < H1; y++) {
      const dy = -(y + 0.5 - H1 / 2) / F1, py0 = Math.floor(y * scale), py1 = Math.min(Hh - 1, Math.floor((y + 1) * scale - 1e-9));
      for (let x = 0; x < W1; x++) {
        const dx = (x + 0.5 - W1 / 2) / F1, c = y * W1 + x;
        const vx = cf[0] + cr[0] * dx + cu[0] * dy, vy = cf[1] + cr[1] * dx + cu[1] * dy, vz = cf[2] + cr[2] * dx + cu[2] * dy;
        CK[c] = 0;
        // the mean level: the sphere (from the world's middle: c = H (2R + H), with no cancellation)
        const a2 = vx * vx + vy * vy + vz * vz, bq = vz * (Rm + H), cq = H * (2 * Rm + H), disc = bq * bq - a2 * cq;
        const tS = disc >= 0 && bq < 0 ? cq / (-bq + Math.sqrt(disc)) : -1;
        if (tS < 0 && vz >= 0) continue;
        // what's drawn on this cell's pixels already: the nearest of it, and whether any of them is still open
        const px0 = Math.floor(x * scale), px1 = Math.min(W - 1, Math.floor((x + 1) * scale - 1e-9));
        let nearZ = Infinity, farZ = 0;
        for (let yy = py0; yy <= py1; yy++) for (let xx = px0; xx <= px1; xx++) { const iz = dep[yy * W + xx], z = iz > 0 ? 1 / iz : Infinity; if (z < nearZ) nearZ = z; if (z > farZ) farZ = z; }
        let tHit = -1, zHit = 0, kind = 0;
        if (vz < 0 && waves) {
          const hh = vx * vx + vy * vy;
          let t = H > amax ? (H - amax) / -vz : 0;
          const tEnd = Math.min(reach, tS > 0 ? tS * 1.5 + 50 : reach, farZ);
          if (t < tEnd) {
            marched++;
            const ax = J[0] * vx + J[1] * vy, ay = J[2] * vx + J[3] * vy, rl = Math.sqrt(a2) / F1, along = 0.5 / Math.max(0.02, -vz / Math.sqrt(a2));
            let pt = t, pg = 1e9, n = 0;
            for (; n < 48 && t < tEnd; n++) {
              const foot = t * rl, g = H + vz * t + hh * t * t * curve - this.heightAt(XY0[0] + ax * t, XY0[1] + ay * t, foot);
              if (g < 0) { tHit = pg < 1e8 ? pt + ((t - pt) * pg) / (pg - g) : t; zHit = H + vz * tHit + hh * tHit * tHit * curve; kind = 1; break; }
              pt = t; pg = g;
              const drop = -vz - 2 * hh * t * curve;
              t += Math.max(g / ((drop > 0 ? drop : 0) + smax * Math.sqrt(hh) + 1e-3), foot * along, 0.05);
            }
            steps += n + 1;
          }
        }
        if (kind === 0 && tS > 0) { tHit = tS; kind = 2; }
        if (kind && tHit < nearZ) { CT[c] = tHit; CZ[c] = zHit; CK[c] = kind; }
      }
    }
    return { marched, steps };
  }

  /**
   * Every pixel shaded: the sea where its cell has it (near, or far as from orbit), the clouds' underside elsewhere. The
   * sea is shaded once a cell of the picture's 320 × 180 (at a finer render scale each of its pixels takes that color,
   * the edges still its own: its depth by its own ray), and the far sea, with no wave a pixel could show, once a block
   * of two by two cells.
   */
  shade(R) {
    const F = this.F, { cf, cr, cu, H, Rm } = F;
    const W1 = 320, H1 = 180, scale = R.scale || 1, W = R.w, Hh = R.h, FOC = R.focal, F1 = FOC / scale, col = R.color, dep = R.depth, out = this.col;
    const CT = this.cells.t, CZ = this.cells.z, CK = this.cells.k, sky = (F.clouds || F.stormXY) && !F.above;
    this.F1 = F1;
    // (each pixel's share a shadow takes: 0, none, where the sea isn't drawn)
    if (!this.sunShare || this.sunShare.length !== W * Hh) this.sunShare = new Uint8Array(W * Hh);
    const sun = this.sunShare;
    sun.fill(255);
    this.frame = (this.frame + 1) | 0; this.nPix = 0; this.nMid = 0;
    let seaPx = 0;
    for (let y = 0; y < H1; y++) {
      const dy1 = -(y + 0.5 - H1 / 2) / F1, py0 = Math.floor(y * scale), py1 = Math.min(Hh - 1, Math.ceil((y + 1) * scale) - 1);
      for (let x = 0; x < W1; x++) {
        const c = y * W1 + x, kind = CK[c], px0 = Math.floor(x * scale), px1 = Math.min(W - 1, Math.ceil((x + 1) * scale) - 1);
        if (!kind) {
          // no sea here: seen from under the clouds, their sheet over it (Blackwater's towers too)
          if (sky) for (let py = py0; py <= py1; py++) for (let px = px0; px <= px1; px++) {
            const k = py * W + px;
            if (dep[k] !== 0) continue;
            const dx = (px + 0.5 - W / 2) / FOC, dy = -(py + 0.5 - Hh / 2) / FOC, vz0 = cf[2] + cr[2] * dx + cu[2] * dy;
            if (vz0 > -0.02) this.skyPixel(R, k, (px + 0.5) / scale, (py + 0.5) / scale, cf[0] + cr[0] * dx + cu[0] * dy, cf[1] + cr[1] * dx + cu[1] * dy, vz0, FOC);
          }
          continue;
        }
        // the cell's sea, by its own ray (the march's), once
        const dx1 = (x + 0.5 - W1 / 2) / F1, tc = CT[c];
        const cx0 = cf[0] + cr[0] * dx1 + cu[0] * dy1, cy0 = cf[1] + cr[1] * dx1 + cu[1] * dy1, cz0 = cf[2] + cr[2] * dx1 + cu[2] * dy1;
        let shaded = false, izC = 0, color = 0, share = 255;
        for (let py = py0; py <= py1; py++) for (let px = px0; px <= px1; px++) {
          const k = py * W + px;
          // each pixel's own hit: on a crest, its ray against the height of the cell's hit; else its own on the sphere
          let t = tc;
          if (scale !== 1) {
            const dx = (px + 0.5 - W / 2) / FOC, dy = -(py + 0.5 - Hh / 2) / FOC;
            const vx0 = cf[0] + cr[0] * dx + cu[0] * dy, vy0 = cf[1] + cr[1] * dx + cu[1] * dy, vz0 = cf[2] + cr[2] * dx + cu[2] * dy;
            if (kind === 1) { t = vz0 < -1e-6 ? (CZ[c] - H) / vz0 : tc; if (!(t > 0)) t = tc; }
            else {
              const a2 = vx0 * vx0 + vy0 * vy0 + vz0 * vz0, bq = vz0 * (Rm + H), cq = H * (2 * Rm + H), disc = bq * bq - a2 * cq;
              if (disc < 0 || bq >= 0) continue;
              t = cq / (-bq + Math.sqrt(disc));
            }
          }
          if (1 / t <= dep[k]) continue;
          if (!shaded) {
            // (big enough on the water that a block of two by two cells shows nothing a cell alone would: blended between
            // the blocks' middles, each shaded once; else this cell's own)
            if (!this.blended(x, y, cx0, cy0, cz0, tc, F1, out)) { izC = this.pixel(cx0, cy0, cz0, tc, F1, out, x + 0.5, y + 0.5); this.nPix++; }
            else izC = 1 / tc;
            color = 0xff000000 | (cl8(out[2]) << 16) | (cl8(out[1]) << 8) | cl8(out[0]);
            share = (SUN_SHARE * 255) | 0; shaded = true;
          }
          seaPx++;
          col[k] = color;
          // (its depth its own, or the clouds' where they hide the water)
          dep[k] = izC > 1 / tc * 1.0000001 ? izC : 1 / t;
          sun[k] = share;
        }
      }
    }
    return seaPx;
  }

  /**
   * A far cell's color (into out, and SUN_SHARE) blended between the middles of the four blocks of two by two cells
   * round it, each shaded once (bmid), where the pixel is big enough on the water (FOOT_BLOCK) that nothing a pixel
   * could show changes within a block; false where that isn't so for all four (the cell is shaded on its own).
   */
  blended(x, y, vx0, vy0, vz0, t, F1, out) {
    const F = this.F, { H, Rm } = F;
    // (the cell's own size on the water)
    const vl = Math.sqrt(vx0 * vx0 + vy0 * vy0 + vz0 * vz0), qx = vx0 * t, qy = vy0 * t, qz = H + vz0 * t;
    const ul = Math.sqrt(qx * qx + qy * qy + (Rm + qz) * (Rm + qz)), mu = -(vx0 * qx + vy0 * qy + vz0 * (Rm + qz)) / (vl * ul);
    const footA = (t * vl) / F1 / slant(mu);
    if (footA < FOOT_BLOCK || mu < 0) return false;
    // (blocks of four by four cells where the pixel is bigger again; two by two where that can't be done)
    return (footA >= FOOT_BLOCK4 && this.blendOn(4, x, y, F1, out)) || this.blendOn(2, x, y, F1, out);
  }
  /** blended's, on the grid of blocks of n × n cells (2 or 4): false where a block's middle isn't sea to blend. */
  blendOn(n, x, y, F1, out) {
    const nw = 320 / n, nh = 180 / n;
    let bi = Math.floor((x + 0.5 - n / 2) / n), bj = Math.floor((y + 0.5 - n / 2) / n);
    if (bi < 0) bi = 0; else if (bi > nw - 2) bi = nw - 2;
    if (bj < 0) bj = 0; else if (bj > nh - 2) bj = nh - 2;
    const a = (x + 0.5 - (n * bi + n / 2)) / n, b = (y + 0.5 - (n * bj + n / 2)) / n, BC = n === 2 ? this.bc : this.bc4, At = n === 2 ? this.bcAt : this.bc4At;
    let r = 0, g = 0, bl = 0, sh = 0;
    for (let q = 0; q < 4; q++) {
      const i = bi + (q & 1), j = bj + (q >> 1), o = j * nw + i;
      if (At[o] !== this.frame) this.bmid(i, j, o, F1, n);
      if (!BC[o * 5 + 4]) return false;
      const w = (q & 1 ? a : 1 - a) * (q >> 1 ? b : 1 - b);
      r += BC[o * 5] * w; g += BC[o * 5 + 1] * w; bl += BC[o * 5 + 2] * w; sh += BC[o * 5 + 3] * w;
    }
    out[0] = r; out[1] = g; out[2] = bl; SUN_SHARE = sh;
    return true;
  }
  /**
   * A block's middle shaded (into bc: r, g, b, the shadow's share, and whether it's sea to blend at all): its ray meeting
   * the water as far off as its four cells' do between them (on a crest the march found, or the mean sea), none where
   * they don't all meet it at about the same distance (a crest's edge, the horizon, the shore).
   */
  bmid(i, j, o, F1, n = 2) {
    const F = this.F, { cf, cr, cu, H, Rm } = F, BC = n === 2 ? this.bc : this.bc4, CT = this.cells.t, CK = this.cells.k;
    (n === 2 ? this.bcAt : this.bc4At)[o] = this.frame;
    BC[o * 5 + 4] = 0;
    // (the block's four corner cells)
    const c0 = n * j * 320 + n * i, e = n - 1, k0 = CK[c0], k1 = CK[c0 + e], k2 = CK[c0 + 320 * e], k3 = CK[c0 + 321 * e];
    if (!k0 || !k1 || !k2 || !k3) return;
    const t0 = CT[c0], t1 = CT[c0 + e], t2 = CT[c0 + 320 * e], t3 = CT[c0 + 321 * e], tmin = Math.min(t0, t1, t2, t3), tmax = Math.max(t0, t1, t2, t3);
    if (tmax > tmin * (n === 2 ? 1.25 : 1.5)) return;
    const dx = (n * i + n / 2 - 160) / F1, dy = -(n * j + n / 2 - 90) / F1;
    const vx0 = cf[0] + cr[0] * dx + cu[0] * dy, vy0 = cf[1] + cr[1] * dx + cu[1] * dy, vz0 = cf[2] + cr[2] * dx + cu[2] * dy;
    let t = Math.sqrt(Math.sqrt(t0 * t1) * Math.sqrt(t2 * t3));
    if (k0 === 2 && k1 === 2 && k2 === 2 && k3 === 2) {
      const a2 = vx0 * vx0 + vy0 * vy0 + vz0 * vz0, bq = vz0 * (Rm + H), cq = H * (2 * Rm + H), disc = bq * bq - a2 * cq;
      if (disc < 0 || bq >= 0) return;
      t = cq / (-bq + Math.sqrt(disc));
    }
    const vl = Math.sqrt(vx0 * vx0 + vy0 * vy0 + vz0 * vz0), qx = vx0 * t, qy = vy0 * t, qz = H + vz0 * t;
    const ul = Math.sqrt(qx * qx + qy * qy + (Rm + qz) * (Rm + qz)), mu = -(vx0 * qx + vy0 * qy + vz0 * (Rm + qz)) / (vl * ul);
    if ((t * vl) / F1 / slant(mu) < FOOT_BLOCK * 0.7) return;
    // (the clouds' sheet over it read wider than the block, so its edges blend between the blocks' middles without steps)
    this.blockN = n; this.pixel(vx0, vy0, vz0, t, F1, BO, n * i + n / 2, n * j + n / 2); this.blockN = 1; this.nMid++;
    BC[o * 5] = BO[0]; BC[o * 5 + 1] = BO[1]; BC[o * 5 + 2] = BO[2]; BC[o * 5 + 3] = SUN_SHARE; BC[o * 5 + 4] = 1;
  }

  /**
   * One pixel of sea: its ray (vx0, vy0, vz0: the eye's frame, as long as its forward part is 1) meeting the water t m
   * ahead. Its color into out; returns its depth (1/z: the water's, or the clouds' over it where they hide it).
   */
  pixel(vx0, vy0, vz0, t, FOC, out, cx, cy) {
    // (cx, cy: where the ray is on the 320 × 180 grid, in cells)
    const F = this.F, { H, Rm, L } = F;
    const vl = Math.sqrt(vx0 * vx0 + vy0 * vy0 + vz0 * vz0), vx = vx0 / vl, vy = vy0 / vl, vz = vz0 / vl;
    const qx = vx0 * t, qy = vy0 * t, qz = H + vz0 * t, dist = t * vl;
    // the point's own up (the sphere's), how high the sun stands over it
    const ul = Math.sqrt(qx * qx + qy * qy + (Rm + qz) * (Rm + qz)), ux = qx / ul, uy = qy / ul, uz = (Rm + qz) / ul;
    let mu = -(vx * ux + vy * uy + vz * uz);
    if (mu < 0.0005) mu = 0.0005;
    const lamG = L[0] * ux + L[1] * uy + L[2] * uz, foot0 = dist / FOC, rho = Math.sqrt(qx * qx + qy * qy);
    // near (its waves) or far (the sea as from orbit), by how big the pixel is on the water: blended between
    const footA = foot0 / slant(mu), wFar = !F.waves || rho >= FAR_M ? 1 : sm((footA - FOOT_NEAR) / (FOOT_FAR - FOOT_NEAR));
    let iz = 1 / t;
    if (wFar < 1) {
      iz = this.near(qx, qy, t, vx, vy, vz, vx0, vy0, vz0, ux, uy, uz, mu, lamG, foot0, rho, out, cx, cy);
      if (wFar > 0) { NO[0] = out[0]; NO[1] = out[1]; NO[2] = out[2]; NO[3] = SUN_SHARE; }
    }
    if (wFar > 0) {
      // far: the sea as the ball has it from orbit (seaFar), no wave a pixel could show
      const { Et, Nt, Ut, Lt } = F;
      const tx = Et[0] * ux + Nt[0] * uy + Ut[0] * uz, ty = Et[1] * ux + Nt[1] * uy + Ut[1] * uz, tz = Et[2] * ux + Nt[2] * uy + Ut[2] * uz;
      const wx = Et[0] * vx + Nt[0] * vy + Ut[0] * vz, wy = Et[1] * vx + Nt[1] * vy + Ut[1] * vz, wz = Et[2] * vx + Nt[2] * vy + Ut[2] * vz;
      // (blended between the nodes round it, each worked out once; where one of them misses the sea, its own)
      let a;
      if (this.fromNodes(this.ngFar, this.ngFarAt, 1, cx, cy, NV)) { out[0] = NV[0]; out[1] = NV[1]; out[2] = NV[2]; SUN_SHARE = NV[3]; }
      else {
        texUV(tx, ty, tz, this.p3);
        seaFar(F.X, tx, ty, tz, this.p3[0], this.p3[1], wx, wy, wz, Lt[0], Lt[1], Lt[2], foot0, out, 0);
      }
      // (the clouds' sheet over it from above: the pixel's own, its edges as sharp as they are)
      a = 0;
      if (F.above && F.clouds) {
        texUV(tx, ty, tz, this.p3);
        a = cloudSheet(F.X, tx, ty, tz, this.p3[0], this.p3[1], wx, wy, wz, foot0 * (this.blockN > 1 ? this.blockN * 1.6 : 1)) * F.sheetK;
        if (a > 0) {
          const sh = 0.03 + sunSoft(lamG), CC = F.CC;
          out[0] += (CC[0] * sh - out[0]) * a; out[1] += (CC[1] * sh - out[1]) * a; out[2] += (CC[2] * sh - out[2]) * a;
          SUN_SHARE *= 1 - a;
        }
      }
      if (wFar >= 1 && a > 0.5 && F.above) iz = 1 / Math.max(1, t - Math.min(165000, CLOUD_H / mu) / vl);
      if (wFar < 1) {
        const k = 1 - wFar;
        out[0] += (NO[0] - out[0]) * k; out[1] += (NO[1] - out[1]) * k; out[2] += (NO[2] - out[2]) * k; SUN_SHARE += (NO[3] - SUN_SHARE) * k;
      }
    }
    this.air(dist, vx, vy, vz, F.H, Math.max(0, qz), out, mu, lamG);
    return iz;
  }

  /** The near sea's pixel (pixel's args): its waves, the water's own color over its floor, the sky in it, foam, clouds. */
  near(qx, qy, t, vx, vy, vz, vx0, vy0, vz0, ux, uy, uz, mu, lamG, foot0, rho, out, cx, cy) {
    const F = this.F, { XY0, J, T0, dfu, dfv, L, Rm, mt } = F, acc = this.acc, levels = F.levels, field = this.field;
    const xp = XY0[0] + J[0] * qx + J[1] * qy, yp = XY0[1] + J[2] * qx + J[3] * qy;
    // how big the pixel is on the water: across it, and along it where the water's seen slant (widened by how far the
    // water slides under it in a frame, so flying low over it doesn't flicker)
    const footA = foot0 / slant(mu), foot = Math.sqrt(footA * footA + F.slide * F.slide);
    const fu = T0[0] + dfu[0] * qx + dfu[1] * qy, fv = T0[1] + dfv[0] * qx + dfv[1] * qy;
    // ── the swell (its trains long: the finest grid holding the point shows them, or past the grids the trains) ──
    acc[0] = acc[1] = acc[2] = acc[3] = 0;
    let Lv = 0;
    while (Lv < levels.length && inside(levels[Lv], xp, yp) < 1) Lv++;
    if (Lv < levels.length) addLevel(levels[Lv], xp, yp, 1, acc);
    else if (levels.length && inside(levels[levels.length - 1], xp, yp) > 0) { const w = inside(levels[levels.length - 1], xp, yp); addLevel(levels[levels.length - 1], xp, yp, w, acc); this.farWaves(xp, yp, foot, 1 - w); }
    else this.farWaves(xp, yp, foot, 1);
    // the floor under it (the open sea's deep enough not to look it up), and how much of the wind's sea the depth lets stand
    let depthM = 1e4, kOpen = 1;
    const LvB = Lv < levels.length ? levels[Lv] : levels[levels.length - 1];
    if (LvB && !LvB.deep) { depthM = -field.bedAtXY(LvB, xp, yp); kOpen = field.kOpenAt(LvB, xp, yp); }
    if (F.G && F.coast) { const gb = this.coastBed(F.G, xp, yp); if (gb !== null) depthM = -gb; }
    // ── the wind's sea at the pixel's size ──
    const Wd = this.wind;
    Wd[0] = Wd[1] = Wd[2] = Wd[3] = Wd[4] = Wd[5] = 0;
    field.windAt(xp, yp, foot, kOpen, Wd);
    const h = acc[0] + Wd[0];
    depthM += h;
    // the slopes from the anchor's plane into the eye's frame; the normal; the slope the pixel leaves unseen (the
    // spectrum's own reckoning near, the latitude's wind farther out: the ball's own from orbit)
    const pe = acc[1] + Wd[1], pn = acc[2] + Wd[2], sx = J[0] * pe + J[2] * pn, sy = J[1] * pe + J[3] * pn;
    // the clouds over the point and what else changes slowly across the picture (once a block of two by two cells):
    // the clouds' shadow on it, the sheet's reflection in it, the sheet over it, the far wind there, the water's mottle
    if (!this.fromNodes(this.ngSlow, this.ngSlowAt, 0, cx, cy, NV)) this.nearClouds(qx, qy, t, vx, vy, vz, vx0, vy0, vz0, ux, uy, uz, mu, foot0, fu, fv, NV);
    const lit = NV[0], mir = NV[1], Ublk = NV[3], mot = NV[4];
    // the clouds' sheet between the eye and the water, seen from above it: the pixel's own (its edges as sharp as they are)
    let above = 0;
    if (F.above && F.clouds && vz0 < 0) {
      const tc = (CLOUD_H - F.H) / vz0;
      if (tc > 0 && tc < t) { this.mapAt(vx0 * tc, vy0 * tc, CLOUD_H); above = cloudAt(F.K, F.cloudOff, UV[0], UV[1], UP[0], UP[1], UP[2], (tc / t) * foot0 * (this.blockN > 1 ? this.blockN * 1.6 : 1)) * F.sheetK; }
    }
    let sig2 = Wd[4] + (1 - (Wd[5] < 1 ? Wd[5] : 1)) * F.sig2CM, Upix = F.U;
    if (rho > FAR_M / 3) {
      const wF = sm((rho - FAR_M / 3) / ((FAR_M * 2) / 3));
      Upix += (Ublk - Upix) * wF;
      sig2 += (coxMunk(Upix) - F.sig2CM) * wF;
    }
    if (sig2 < 0.002) sig2 = 0.002;
    let nx = ux - sx, ny = uy - sy, nz = uz;
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= nl; ny /= nl; nz /= nl;
    // the water's own color: deep water's, the floor through it where it's shallow
    const n2 = WATER.n * WATER.n, cv = Math.sqrt(Math.max(0, 1 - (1 - mu * mu) / n2)), cs = Math.sqrt(Math.max(0, 1 - (1 - lamG * lamG) / n2));
    const pat = depthM < 40 && foot < 8 ? (detail(xp * 0.11 + 31, yp * 0.11) - 0.5) * (1 - foot / 8) : 0;
    const bed = depthM > 90 ? deepBody(SF2) : waterBody(depthM, cv, cs, sm(0.35 + pat * 2.2), SF2);
    SF2[0] *= mot; SF2[1] *= mot; SF2[2] *= mot;
    const shoreFoam = depthM < 2.6 ? this.wash(xp, yp, depthM, foot, h, mt) : 0;
    const F0 = seaLight(SF2[0], SF2[1], SF2[2], bed, nx, ny, nz, ux, uy, uz, vx, vy, vz, L[0], L[1], L[2], sig2, F.skyC, F.skyA, lit, (Upix === F.U ? F.wc : whitecapCover(Upix)) * (1 - (Wd[5] < 1 ? Wd[5] : 1)), out, F.X.dust);
    // the lamps' pools: a racer's underglow and headlamp lighting the water under and before it: the card's only (gpu-sea.js, the user's
    // call: new effects on the card); F.lamps stays for the card's frame, F.cpuLamps (off) would light them here too
    if (F.cpuLamps && F.lamps.length) {
      const LQ = SEA_LAMP, hz = vz0 * t; // (the water point's height over the eye's: the eye is at (0, 0, H) in this frame)
      let pool = 0;
      for (const l of F.lamps) {
        // (from the lamp to the water point: the lamp's place is the eye's plus its own, its height up from the eye's)
        const ax = qx - l.p[0], ay = qy - l.p[1], az = hz - l.p[2], dl = Math.sqrt(ax * ax + ay * ay + az * az);
        if (dl > l.range || dl < 0.01) continue;
        const cone = coneFalloff((ax * l.d[0] + ay * l.d[1] + az * l.d[2]) / dl, LQ.cone[0], LQ.cone[1]), fc = -(ax * nx + ay * ny + az * nz) / dl + LQ.face;
        pool += l.k * rangeFalloff(dl, l.range) * cone * (fc <= 0 ? 0 : fc >= 1 ? 1 : fc);
      }
      if (pool > 0) { out[0] += LQ.tint[0] * LQ.k * pool; out[1] += LQ.tint[1] * LQ.k * pool; out[2] += LQ.tint[2] * LQ.k * pool; }
    }
    // the sky's clouds in the water, mirrored
    if (mir > 0 && F0 > 0.03) {
      const CC = F.CC, shC = 0.03 + sunSoft(L[2]), ca = mir * F0 * 0.85;
      out[0] += (CC[0] * shC * 0.85 - out[0] * 0.5) * ca; out[1] += (CC[1] * shC * 0.85 - out[1] * 0.5) * ca; out[2] += (CC[2] * shC * 0.87 - out[2] * 0.5) * ca;
    }
    // sunlight through a thin crest, seen toward the sun: emerald (the light the crest's water lets through it)
    if (h > 0 && L[2] > 0) {
      const toward = (vx * L[0] + vy * L[1]) / ((Math.sqrt(vx * vx + vy * vy) || 1) * F.Lh);
      if (toward > 0) {
        const k2 = toward * toward, crest = Math.min(1, h / F.amax) * k2 * k2 * 0.55 * lit * Math.min(1, L[2] * 4) * CREST_T;
        out[0] += 14 * crest; out[1] += 125 * crest; out[2] += 105 * crest;
      }
    }
    // foam
    // (under a cloud the sun's light is the cloud's diffuse glow, lit's 0.28 at the most: only the rest, 1 − its cover, is
    // the sun's own, the share a shadow takes; and under a thick one the sky's light round it is dimmer too)
    const direct = lit >= 1 ? 1 : lit > 0.28 ? (lit - 0.28) / 0.72 : 0;
    const foam = this.foam(xp, yp, h, foot, foot0, shoreFoam, Wd[3]);
    if (foam > 0) {
      const sk0 = lamG * 2.5 + 0.3, skyK = F.skyA * (sk0 <= 0 ? 0 : sk0 >= 1 ? 1 : sk0), amb = 0.45 + 0.55 * direct;
      const sunF = sunSoft(lamG) * lit, fl = WATER.foamA * 255 * ((0.3 * amb + 0.03) + sunF) + 0.12 * skyK * F.skyC[2] * amb;
      out[0] += (fl * 0.98 - out[0]) * foam; out[1] += (fl - out[1]) * foam; out[2] += (fl * 1.01 - out[2]) * foam;
      SUN_SHARE += ((WATER.foamA * 255 * sunF) / Math.max(1, fl) - SUN_SHARE) * foam;
    }
    if (direct < 1) SUN_SHARE *= lit > 0 ? direct / lit : 0;
    // the clouds' sheet between the eye and the water, seen from above it
    if (above > 0) {
      const CC = F.CC, shC = 0.03 + sunSoft(lamG);
      out[0] += (CC[0] * shC - out[0]) * above; out[1] += (CC[1] * shC - out[1]) * above; out[2] += (CC[2] * shC - out[2]) * above;
      SUN_SHARE *= 1 - above;
      if (above > 0.5 && vz0 < 0) return 1 / ((CLOUD_H - F.H) / vz0);
    }
    return 1 / t;
  }

  /**
   * What changes slowly over a near point of the sea (into CB: [lit, the reflected sheet's cover, the sheet's cover
   * between the eye and the water, the far wind (m/s), the water's mottle]): the clouds' sheet where the sun's ray from
   * the water meets it (its shadow, soft), where the eye's ray mirrored off the mean sea meets it, and from above where
   * the eye's ray crossed it.
   */
  nearClouds(qx, qy, t, vx, vy, vz, vx0, vy0, vz0, ux, uy, uz, mu, foot0, fu, fv, CB) {
    const F = this.F, { L } = F, K = F.K;
    // (the far wind: its latitude's, more under Damian's clouds; the water's mottle)
    const cl0 = K.C ? cloudCover(K.C, fu + F.cloudOff, fv, 1e9, F.rKm, F.seed) : 0;
    CB[3] = farWind(F.body, Math.asin(Et2(F, ux, uy, uz)), cl0, F.seaK);
    MOT[0] = MOT[1] = MOT[2] = 1;
    CB[4] = waterMottle(fu, fv, foot0, F.rKm, F.seed, MOT)[0];
    if (!F.clouds) { CB[0] = 1; CB[1] = 0; CB[2] = 0; return; }
    let lit = 1, mir = 0, above = 0;
    if (L[2] > 0.02) {
      const s = Math.min(CLOUD_H / L[2], 165000), x = qx + L[0] * s, y = qy + L[1] * s;
      this.mapAt(x, y, CLOUD_H);
      lit = 1 - 0.72 * cloudAt(K, F.cloudOff, UV[0], UV[1], UP[0], UP[1], UP[2], foot0 > SHADE_FOOT ? foot0 : SHADE_FOOT, 3);
    }
    // the reflection off the mean sea: up to the sheet (from above the sheet, the far side of it)
    const rz = vz + 2 * mu * uz;
    if (rz > 0.02 && !F.above) {
      const s = Math.min(CLOUD_H / rz, 120000), rx = vx + 2 * mu * ux, ry = vy + 2 * mu * uy, x = qx + rx * s, y = qy + ry * s, d = s + t;
      this.mapAt(x, y, CLOUD_H);
      mir = cloudAt(K, F.cloudOff, UV[0], UV[1], UP[0], UP[1], UP[2], Math.max(foot0, d / 400), 3) * Math.exp(-hazeTau(F.beta, s, 0, CLOUD_H)) * F.sheetK;
    }
    CB[0] = lit; CB[1] = mir; CB[2] = above;
  }
  /**
   * What changes slowly across the picture at a ray (cx, cy on the 320 × 180 grid, in cells), blended between the four
   * nodes round it (every four cells; each worked out once a frame, the first time it's asked for): into out (five
   * values). which: 0 the near sea's clouds, wind and mottle (nearClouds), 1 the far sea's color (seaFar: r, g, b, the
   * shadow's share, the cloud over it). False where a node's ray misses the sea (the caller works its own out).
   */
  fromNodes(G, At, which, cx, cy, out) {
    const gx = cx / 4, gy = cy / 4;
    let i = Math.floor(gx), j = Math.floor(gy);
    if (i < 0) i = 0; else if (i > NG_W - 2) i = NG_W - 2;
    if (j < 0) j = 0; else if (j > NG_H - 2) j = NG_H - 2;
    const a = gx - i, b = gy - j, fr = this.frame;
    out[0] = out[1] = out[2] = out[3] = out[4] = 0;
    for (let q = 0; q < 4; q++) {
      const o = (j + (q >> 1)) * NG_W + i + (q & 1);
      if (At[o] !== fr && At[o] !== -fr) this.node(G, At, which, o);
      if (At[o] !== fr) return false;
      const w = (q & 1 ? a : 1 - a) * (q >> 1 ? b : 1 - b), p = o * 5;
      out[0] += G[p] * w; out[1] += G[p + 1] * w; out[2] += G[p + 2] * w; out[3] += G[p + 3] * w; out[4] += G[p + 4] * w;
    }
    return true;
  }
  /** A node worked out (fromNodes's): its ray to the mean sea, and the slow terms or the far sea's color there. */
  node(G, At, which, o) {
    const F = this.F, { cf, cr, cu, H, Rm, L } = F, F1 = this.F1, i = o % NG_W, j = (o / NG_W) | 0;
    At[o] = -this.frame;
    const dx = (4 * i - 160) / F1, dy = -(4 * j - 90) / F1;
    const vx0 = cf[0] + cr[0] * dx + cu[0] * dy, vy0 = cf[1] + cr[1] * dx + cu[1] * dy, vz0 = cf[2] + cr[2] * dx + cu[2] * dy;
    const a2 = vx0 * vx0 + vy0 * vy0 + vz0 * vz0, bq = vz0 * (Rm + H), cq = H * (2 * Rm + H), disc = bq * bq - a2 * cq;
    if (disc < 0 || bq >= 0) return;
    const t = cq / (-bq + Math.sqrt(disc)), vl = Math.sqrt(a2), vx = vx0 / vl, vy = vy0 / vl, vz = vz0 / vl;
    const qx = vx0 * t, qy = vy0 * t, qz = H + vz0 * t, ul = Math.sqrt(qx * qx + qy * qy + (Rm + qz) * (Rm + qz)), ux = qx / ul, uy = qy / ul, uz = (Rm + qz) / ul;
    let mu = -(vx * ux + vy * uy + vz * uz);
    if (mu < 0.0005) mu = 0.0005;
    const foot0 = (t * vl) / F1, p = o * 5;
    if (which === 0) {
      const { T0, dfu, dfv } = F, fu = T0[0] + dfu[0] * qx + dfu[1] * qy, fv = T0[1] + dfv[0] * qx + dfv[1] * qy;
      this.nearClouds(qx, qy, t, vx, vy, vz, vx0, vy0, vz0, ux, uy, uz, mu, foot0, fu, fv, NS);
      for (let q = 0; q < 5; q++) G[p + q] = NS[q];
    } else {
      const { Et, Nt, Ut, Lt } = F;
      const tx = Et[0] * ux + Nt[0] * uy + Ut[0] * uz, ty = Et[1] * ux + Nt[1] * uy + Ut[1] * uz, tz = Et[2] * ux + Nt[2] * uy + Ut[2] * uz;
      const wx = Et[0] * vx + Nt[0] * vy + Ut[0] * vz, wy = Et[1] * vx + Nt[1] * vy + Ut[1] * vz, wz = Et[2] * vx + Nt[2] * vy + Ut[2] * vz;
      texUV(tx, ty, tz, this.p3);
      seaFar(F.X, tx, ty, tz, this.p3[0], this.p3[1], wx, wy, wz, Lt[0], Lt[1], Lt[2], foot0, NS, 0);
      G[p] = NS[0]; G[p + 1] = NS[1]; G[p + 2] = NS[2]; G[p + 3] = SUN_SHARE; G[p + 4] = 0;
    }
    void L;
    At[o] = this.frame;
  }

  /** A point px, py m east and north of the point under the eye, pz up: its texels (into UV) and its up in the map's frame (UP). */
  mapAt(px, py, pz) {
    const { T0, dfu, dfv, Rm, Ut, Et, Nt } = this.F;
    const lx = Ut[0] * (Rm + pz) + Et[0] * px + Nt[0] * py, ly = Ut[1] * (Rm + pz) + Et[1] * px + Nt[1] * py, lz = Ut[2] * (Rm + pz) + Et[2] * px + Nt[2] * py, ll = Math.sqrt(lx * lx + ly * ly + lz * lz);
    UP[0] = lx / ll; UP[1] = ly / ll; UP[2] = lz / ll;
    const r = Math.sqrt(px * px + py * py);
    if (r < FAR_M) { UV[0] = T0[0] + dfu[0] * px + dfu[1] * py; UV[1] = T0[1] + dfv[0] * px + dfv[1] * py; } else texUV(UP[0], UP[1], UP[2], UV);
  }

  /** The shore's wash: lace where the water's only a couple of meters deep, coming and going with the waves (0..1). */
  wash(xp, yp, depthM, foot, h, mt) {
    const lace = fade2(xp * 0.44 + 57, yp * 0.44, mt * 0.12) + 0.2 * Math.sin(depthM * 3 + h * 2 - mt);
    return (1 - sm((depthM - 0.1) / 2.3)) * sm((lace - 0.3) / Math.max(0.08, Math.min(0.4, foot * 0.4)));
  }

  /**
   * How much foam a pixel shows (0..1): whitecaps where crests folded in the last few seconds (the spectrum's, faded
   * as foam fades: a hard-edged mask as near as the pixel shows it, softening only as the pixel grows past its lace),
   * the surf over the reef where the waves break by depth, the shore's wash, and the wind's streaks: windrows from a
   * fresh breeze and the long lines of spume in a gale, each a line some tens of centimeters across seen through a
   * pixel's width (a far one a faint thread, never a flicker).
   */
  foam(xp, yp, h, foot, foot0, shoreFoam, fw) {
    const F = this.F, mt = F.mt;
    let foam = shoreFoam;
    if (fw > 0.01) {
      // (near, a hard-edged lace; far, where a pixel holds many whitecaps, how much of it they cover)
      const far = sm((foot - 1.5) / 6);
      let v = fw * far;
      if (far < 1) { const lace = fade2(xp * 0.9 + 91, yp * 0.9 + 13, mt * 0.25); v += sm((fw * (0.6 + 0.8 * lace) - 0.42) / Math.max(0.05, Math.min(0.5, foot * 0.2))) * (1 - far); }
      if (v > foam) foam = v;
    }
    if (F.G && F.coast) {
      const sf = this.coastSurf(F.G, xp, yp);
      if (sf > 0) { const v = sf * sm(0.35 + h / F.amax) * sm((fade2(xp * 0.3 + 7, yp * 0.3 + 101, mt * 0.2) + sf - 0.55) / Math.max(0.2, Math.min(0.5, foot * 0.2))); if (v > foam) foam = v; }
    }
    if (F.streak > 0) {
      const U = F.U, across = -F.windN * xp + F.windE * yp, alongW = F.windE * xp + F.windN * yp - F.drift;
      const S1 = 14 + 1.5 * U, w1 = 0.7 + 0.04 * U, idx = Math.round(across / S1), dl = Math.abs(across - idx * S1);
      const cover = Math.max(0, Math.min(dl + foot0 / 2, w1 / 2) - Math.max(dl - foot0 / 2, -w1 / 2)) / Math.max(foot0, 1e-3);
      // (broken into lengths of some tens of meters, fainter where the pixel is wider than the line is long)
      if (cover > 0) { const v = Math.min(1, cover) * F.streak * 0.45 * sm((detail(alongW * 0.035 + 149, idx * 0.37) - 0.55) / 0.2) * sm(1.5 - foot0 / 6); if (v > foam) foam = v; }
      if (F.spume > 0) {
        const S2 = 5.5, w2 = 0.9, i2 = Math.round(across / S2 + 0.5), d2 = Math.abs(across - (i2 - 0.5) * S2);
        const c2 = Math.max(0, Math.min(d2 + foot0 / 2, w2 / 2) - Math.max(d2 - foot0 / 2, -w2 / 2)) / Math.max(foot0, 1e-3);
        if (c2 > 0) { const v = Math.min(1, c2) * F.spume * sm((detail(alongW * 0.012 + 211, i2 * 0.41 + 37) - 0.3) / 0.2); if (v > foam) foam = v; }
      }
    }
    return foam;
  }

  /**
   * The air between the eye (H m up) and a point dist m off along the ray (vx, vy, vz: unit, the eye's frame) at height
   * z (m): Koschmieder's haze (thinning with height), toward the sky's own color along that ray at the horizon there
   * (so far off the sea becomes the horizon's sky); from high up, the ball's limb and rim, as sphereFill draws them.
   */
  air(dist, vx, vy, vz, H, z, out, mu, lamG) {
    const F = this.F, atmo = F.atmo;
    if (!atmo) return;
    {
      const T = Math.exp(-hazeTau(F.beta, dist, H, z)), hz = 1 - T;
      if (hz > 0.002) {
        // (the sky along the ray, as drawn: at the horizon for a ray down to the sea)
        const s = vz > 0 ? vx * F.L[0] + vy * F.L[1] + vz * F.L[2] : (vx * F.L[0] + vy * F.L[1]) / (Math.sqrt(vx * vx + vy * vy) || 1);
        skyLight(F.skyC, F.skyK, vz > 0 ? vz : 0, s, HZC);
        out[0] += (HZC[0] - out[0]) * hz; out[1] += (HZC[1] - out[1]) * hz; out[2] += (HZC[2] - out[2]) * hz;
      }
    }
    if (F.wOrb > 0) {
      const m1 = 1 - mu, w = F.wOrb;
      if (F.limb) { const lw = m1 * Math.sqrt(Math.sqrt(m1)) * 0.85 * Math.max(0, Math.min(1, lamG * 1.3 + 0.45)) * w, c = F.limb; out[0] += (c[0] - out[0]) * lw; out[1] += (c[1] - out[1]) * lw; out[2] += (c[2] - out[2]) * lw; }
      const rim = m1 * m1 * m1 * atmo * Math.max(0, Math.min(1, lamG + 0.35)) * w, c = F.rimC;
      if (c) { out[0] += (c[0] - out[0]) * rim; out[1] += (c[1] - out[1]) * rim; out[2] += (c[2] - out[2]) * rim; }
    }
  }

  /**
   * The sea's height for the march at (x, y) of the anchor's plane, from the grid a pixel of foot meters reads (the swell
   * and the wind's long waves: sea-field.js hm), the wind's short waves added where they could stand a pixel tall.
   */
  heightAt(x, y, foot) {
    const levels = this.F.levels;
    let L = foot > 4 ? (Math.log(foot / 2) / LN4) | 0 : 0, h = 0, Lv = null;
    for (; L < levels.length; L++) {
      Lv = levels[L];
      const N = Lv.N, fx = (x - Lv.x0) / Lv.s, fy = (y - Lv.y0) / Lv.s;
      if (fx < 0 || fy < 0 || fx >= N - 1 || fy >= N - 1) { Lv = null; continue; }
      const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, o = j * N + i, H = Lv.hm;
      h = (H[o] * (1 - a) + H[o + 1] * a) * (1 - b) + (H[o + N] * (1 - a) + H[o + N + 1] * a) * b;
      break;
    }
    return foot < 0.4 ? h + this.field.windA(x, y, foot, Lv ? this.field.kOpenAt(Lv, x, y) : 1) : h;
  }

  /**
   * Past the swell's grids: its trains themselves, those long enough to show at this pixel's size (faded as a grid fades
   * them, its texel half the pixel), added into acc with weight w.
   */
  farWaves(x, y, foot, w) {
    const F = this.F, acc = this.acc, s = foot / 2;
    let h = 0, he = 0, hn = 0, brk = 0;
    if (F.lamMax > 4 * s) {
      // (longest first: past the first too short to show, none of the rest shows either)
      const T = F.farT;
      for (let i = 0; i < T.length; i++) {
        const t = T[i], fade = trainFade(t.lam / s);
        if (fade <= 0) break;
        const p = t.kx * x + t.ky * y + t.ph, a = t.a * fade, sn = Math.sin(p), cs = Math.cos(p);
        h += a * sn; he += a * t.kx * cs; hn += a * t.ky * cs; brk += a * t.q * sn;
      }
      const S = F.farS;
      if (S) {
        const sw = stormWeight(x, y);
        if (sw > 0) for (let i = 0; i < S.length; i++) {
          const t = S[i], fade = trainFade(t.lam / s);
          if (fade <= 0) break;
          const p = t.kx * x + t.ky * y + t.ph, a = t.a * fade * sw, sn = Math.sin(p), cs = Math.cos(p);
          h += a * sn; he += a * t.kx * cs; hn += a * t.ky * cs; brk += a * t.q * sn;
        }
      }
      acc[0] += h * w; acc[1] += he * w; acc[2] += hn * w; acc[3] += brk * w;
    }
  }

  /** The coast's floor at (x, y) of its anchor's plane (m), from its waves' grid, or null off it. */
  coastBed(G, x, y) {
    const fx = (x - G.x0) / G.s, fy = (y - G.x0) / G.s, n = G.n;
    if (fx < 0 || fy < 0 || fx >= n - 1 || fy >= n - 1) return null;
    const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, o = j * n + i, B = G.bed;
    return (B[o] * (1 - a) + B[o + 1] * a) * (1 - b) + (B[o + n] * (1 - a) + B[o + n + 1] * a) * b;
  }
  /** How hard the surf breaks at (x, y) of the coast's plane (0..1), or 0 off its grid. */
  coastSurf(G, x, y) {
    const fx = (x - G.x0) / G.s, fy = (y - G.x0) / G.s, n = G.n;
    if (fx < 0 || fy < 0 || fx >= n - 1 || fy >= n - 1) return 0;
    const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, o = j * n + i, S = G.surf;
    return ((S[o] * (1 - a) + S[o + 1] * a) * (1 - b) + (S[o + n] * (1 - a) + S[o + n + 1] * a) * b) / 255;
  }

  /**
   * A pixel of sky seen from under the clouds (k: its index in the picture; (xs, ys) its place on the 320 × 180 grid;
   * its ray (vx0, vy0, vz0) in the eye's frame): the clouds' sheet's underside where the ray meets it, Blackwater's towers
   * where the ray passes through them, each through the air between. The sheet's cover and its distance are worked out
   * at the corners of blocks of two by two cells and blended between them (the clouds change slowly across the sky).
   */
  skyPixel(R, k, xs, ys, vx0, vy0, vz0, FOC) {
    const F = this.F, col = R.color, p = col[k];
    let r = p & 255, g = (p >>> 8) & 255, b = (p >>> 16) & 255;
    // the sheet: its cover and its distance at the block's corners, bilinear
    if (vz0 > 0.004) {
      const gx = xs / 2, gy = ys / 2, i = Math.min(159, gx | 0), j = Math.min(89, gy | 0), a = gx - i, c = gy - j;
      const o00 = j * 161 + i, o10 = o00 + 1, o01 = o00 + 161, o11 = o01 + 1;
      if (this.skyGAt[o00] !== this.frame) this.skyCorner(o00);
      if (this.skyGAt[o10] !== this.frame) this.skyCorner(o10);
      if (this.skyGAt[o01] !== this.frame) this.skyCorner(o01);
      if (this.skyGAt[o11] !== this.frame) this.skyCorner(o11);
      const G = this.skyG, w00 = (1 - a) * (1 - c), w10 = a * (1 - c), w01 = (1 - a) * c, w11 = a * c;
      const cov = G[o00 * 4] * w00 + G[o10 * 4] * w10 + G[o01 * 4] * w01 + G[o11 * 4] * w11;
      if (cov > 0.004) {
        const shade = G[o00 * 4 + 1] * w00 + G[o10 * 4 + 1] * w10 + G[o01 * 4 + 1] * w01 + G[o11 * 4 + 1] * w11, T = G[o00 * 4 + 2] * w00 + G[o10 * 4 + 2] * w10 + G[o01 * 4 + 2] * w01 + G[o11 * 4 + 2] * w11;
        const CC = F.CC, cr = CC[0] * shade, cg = CC[1] * shade, cb = CC[2] * shade, a2 = cov * T;
        r += (cr - r) * a2; g += (cg - g) * a2; b += (cb - b) * a2;
        if (cov > 0.5) R.depth[k] = 1 / Math.max(1, G[o00 * 4 + 3] * w00 + G[o10 * 4 + 3] * w10 + G[o01 * 4 + 3] * w01 + G[o11 * 4 + 3] * w11);
      }
    }
    // Blackwater's towers
    RGB[0] = r; RGB[1] = g; RGB[2] = b;
    if (F.stormXY) {
      // (once a cell of the 320 × 180 grid, by its middle's ray: at a finer scale its pixels take it)
      const ci = (ys | 0) * 320 + (xs | 0), S = this.stC;
      if (this.stAt !== ci || this.stFrame !== this.frame) {
        this.stAt = ci; this.stFrame = this.frame; S[0] = 0; S[4] = 0;
        const dxc = ((xs | 0) + 0.5 - 160) / this.F1, dyc = -((ys | 0) + 0.5 - 90) / this.F1, { cf, cr, cu } = F;
        this.stormPixel(cf[0] + cr[0] * dxc + cu[0] * dyc, cf[1] + cr[1] * dxc + cu[1] * dyc, cf[2] + cr[2] * dxc + cu[2] * dyc, S);
      }
      if (S[0] > 0) { const a = S[0]; RGB[0] += (S[1] - RGB[0]) * a; RGB[1] += (S[2] - RGB[1]) * a; RGB[2] += (S[3] - RGB[2]) * a; if (S[4] > 0) R.depth[k] = Math.max(R.depth[k], S[4]); }
    }
    col[k] = 0xff000000 | (cl8(RGB[2]) << 16) | (cl8(RGB[1]) << 8) | cl8(RGB[0]);
  }
  /** The sky's clouds at a corner of the grid of blocks (o: its index on the 161 × 91 grid): [cover, shade, seen, dist]. */
  skyCorner(o) {
    const F = this.F, { H, Rm, curve, Et, Nt, Ut, T0, dfu, dfv, L, cf, cr, cu } = F, G = this.skyG, gi = o % 161, gj = (o / 161) | 0;
    this.skyGAt[o] = this.frame;
    G[o * 4] = 0; G[o * 4 + 1] = 1; G[o * 4 + 2] = 1; G[o * 4 + 3] = 0;
    const F1 = this.F1, dx = (gi * 2 - 160) / F1, dy = -(gj * 2 - 90) / F1;
    const vx0 = cf[0] + cr[0] * dx + cu[0] * dy, vy0 = cf[1] + cr[1] * dx + cu[1] * dy, vz0 = cf[2] + cr[2] * dx + cu[2] * dy;
    if (vz0 <= 0.002) return;
    // where the ray climbs to the sheet (the sheet curving away below it: the quadratic's nearer root)
    const hh = vx0 * vx0 + vy0 * vy0, A = hh * curve, B = vz0, Cq = H - CLOUD_H, disc = B * B - 4 * A * Cq;
    if (disc < 0) return;
    const tc = (2 * -Cq) / (B + Math.sqrt(disc));
    if (!(tc > 0)) return;
    const cx = vx0 * tc, cy = vy0 * tc, rc = Math.sqrt(cx * cx + cy * cy);
    if (rc > 250000) return;
    let lx = Ut[0] * (Rm + CLOUD_H) + Et[0] * cx + Nt[0] * cy, ly = Ut[1] * (Rm + CLOUD_H) + Et[1] * cx + Nt[1] * cy, lz = Ut[2] * (Rm + CLOUD_H) + Et[2] * cx + Nt[2] * cy;
    const ll = Math.sqrt(lx * lx + ly * ly + lz * lz); lx /= ll; ly /= ll; lz /= ll;
    let fu, fv;
    if (rc < FAR_M) { fu = T0[0] + dfu[0] * cx + dfu[1] * cy; fv = T0[1] + dfv[0] * cx + dfv[1] * cy; }
    else { texUV(lx, ly, lz, this.p3); fu = this.p3[0]; fv = this.p3[1]; }
    const vl = Math.sqrt(hh + vz0 * vz0), dist = tc * vl, el = vz0 / vl;
    const a = cloudAt(F.K, F.cloudOff, fu, fv, lx, ly, lz, ((dist / F1) * 3) / Math.max(0.05, el)) * F.sheetK; // (as wide as the corners are apart and half again: no steps between them)
    if (a <= 0) return;
    // the cloud's light: the sky's all round it, the sun's through it (less the thicker it is), more on its sunlit sides
    // seen low toward the horizon, and the silver of its edges toward the sun
    const sunU = sunSoft(L[2]), toSun = (vx0 * L[0] + vy0 * L[1] + vz0 * L[2]) / vl;
    const side = (1 - el) ** 4, ts = toSun > 0 ? toSun ** 8 : 0;
    const shade = 0.06 + 0.3 * F.skyK + sunU * (0.42 * (1 - 0.45 * a) + 0.3 * side + 0.5 * ts * (1 - a));
    G[o * 4] = a; G[o * 4 + 1] = shade; G[o * 4 + 2] = Math.exp(-hazeTau(F.beta, dist, H, CLOUD_H)); G[o * 4 + 3] = dist;
  }
  /**
   * Blackwater's towers along a ray from the eye (vx0, vy0, vz0, the eye's frame): where the ray, climbing, passes
   * through the storm's column (its ragged footprint, its billowing tops) between its base and its tops, the cloud there
   * (dark in its body, its sunward tops bright) through the air between: into out [its opacity, r, g, b, 1 / its
   * distance where it hides what's behind, else 0]. From under the storm, its base overhead.
   */
  stormPixel(vx0, vy0, vz0, out) {
    const F = this.F, S = F.stormXY, H = F.H, vh = Math.sqrt(vx0 * vx0 + vy0 * vy0);
    if (vh < 1e-6) return;
    // the ray's track on the eye's plane, in the storm's own frame (m from its middle, along the coast's east and north)
    const ux = vx0 / vh, uy = vy0 / vh, tanE = vz0 / vh;
    const ox = -S.x, oy = -S.y, ex = ox * S.ce[0] + oy * S.ce[1], ey = ox * S.cn[0] + oy * S.cn[1], dx = ux * S.ce[0] + uy * S.ce[1], dy = ux * S.cn[0] + uy * S.cn[1];
    // (the ray's horizontal reach through the storm's ellipse, a little wider than its core for its ragged edge)
    const ax = STORM.ax * 1.35, ay = STORM.ay * 1.35, qa = (dx * dx) / (ax * ax) + (dy * dy) / (ay * ay), qb = 2 * ((ex * dx) / (ax * ax) + (ey * dy) / (ay * ay)), qc = (ex * ex) / (ax * ax) + (ey * ey) / (ay * ay) - 1, dsc = qb * qb - 4 * qa * qc;
    if (dsc <= 0) return;
    let s0 = (-qb - Math.sqrt(dsc)) / (2 * qa), s1 = (-qb + Math.sqrt(dsc)) / (2 * qa);
    if (s1 <= 0) return;
    if (s0 < 0) s0 = 0;
    const curve = F.curve, zb = STORM.base * 0.8;
    if (H < zb) {
      // (from under its base: no tower until the ray has climbed to it, z(s) = zb's nearer root)
      const dq = tanE * tanE - 4 * curve * (zb - H);
      if (dq < 0 || tanE <= 0) return;
      const sb = (2 * (zb - H)) / (tanE + Math.sqrt(dq));
      if (sb >= s1) return;
      if (sb > s0) s0 = sb;
    }
    // march the track for the first point inside a tower (under its top, over its base), then close in on its edge,
    // so neighboring rays find the same edge (no stripes)
    const n = 40, ds = (s1 - s0) / n;
    const inside = (s) => { const z = H + s * tanE - s * s * curve, px = ex + dx * s, py = ey + dy * s, c = stormAt(px, py); return c > 0.04 && z > STORM.base * 0.8 && z < stormTop(px, py) ? c : 0; };
    let prev = s0;
    for (let i = 0; i <= n; i++) {
      const s = s0 + ds * i;
      if (!inside(s)) { prev = s; continue; }
      let lo = prev, hi = s;
      for (let q = 0; q < 5; q++) { const m = (lo + hi) / 2; if (inside(m)) hi = m; else lo = m; }
      const sh = hi, z = H + sh * tanE - sh * sh * curve, px = ex + dx * sh, py = ey + dy * sh, top = stormTop(px, py);
      // (how thick a cloud the ray goes into: the most of it over the next 2.4 km of its track, not only its ragged edge's
      // where it enters, which is always thin)
      let c = stormAt(px, py);
      for (let q = 1; q <= 4; q++) { const cq = inside(sh + q * 600); if (cq > c) c = cq; }
      // its light: its towers' tops white in the sun, its body gray, its base dark with rain; the ragged edge (and a top's
      // last few hundred meters) thin
      const up = Math.max(0, Math.min(1, (z - STORM.base) / (top - STORM.base))), L = F.L, sunU = sunSoft(L[2]);
      const lightK = 0.16 + 0.1 * F.skyK + sunU * (0.85 * up * Math.sqrt(up) + 0.2 * Math.max(0, -(ux * L[0] + uy * L[1])) * up);
      const edge = Math.min(1, c * 2.2) * Math.min(1, (top - z) / 400 + 0.15);
      const CC = F.CC, cr = CC[0] * lightK * 0.9, cg = CC[1] * lightK * 0.94, cb = CC[2] * lightK;
      // (seen through the air between: its haze the sky's own color along the ray, which it fades into)
      const dist = sh * Math.sqrt(1 + tanE * tanE), T = Math.exp(-hazeTau(F.beta, dist, H, z)), a = edge * T;
      out[0] = a; out[1] = cr; out[2] = cg; out[3] = cb; out[4] = edge > 0.5 ? 1 / dist : 0;
      return;
    }
  }
}
/** The slow terms' node grid: every four cells of the 320 × 180 grid (fromNodes). */
const NG_W = 81, NG_H = 46;
const NV = new Float64Array(5), NS = new Float64Array(5), BO = new Float64Array(3), MOT = [1, 1, 1], SF2 = [0, 0, 0], UV = [0, 0], UP = [0, 0, 0], HZC = [0, 0, 0], RGB = new Float64Array(3), NO = new Float64Array(4);
/** The sine of the latitude of a point of the eye's frame (its up ux, uy, uz there), in the map's frame. */
const Et2 = (F, ux, uy, uz) => { const tz = F.Et[2] * ux + F.Nt[2] * uy + F.Ut[2] * uz; return tz > 1 ? 1 : tz < -1 ? -1 : tz; };
/** The grids when there are none to work out (the eye too high for any wave to show). */
const NO_FIELD = { levels: [], amax: 0, smax: 0, G: null, ms: 0 };
/** How much of the light under a crest gets through its last meter and a half of water (green's share). */
const CREST_T = Math.exp(-WATER.Kd[1] * 1.5);
/** e^(−x) from a table (x ≥ 0; 0 past 16). */
const EXP_T = Float32Array.from({ length: 4097 }, (_, i) => Math.exp(-i / 256));
const expN = (x) => (x >= 16 ? 0 : x <= 0 ? 1 : EXP_T[(x * 256) | 0]);

const cl8 = (v) => (v <= 0 ? 0 : v >= 255 ? 255 : v | 0);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const wrapD = (d) => (d > TEX_W / 2 ? d - TEX_W : d < -TEX_W / 2 ? d + TEX_W : d);
